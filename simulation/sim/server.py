"""WebSocket server for the Next.js app: ws://127.0.0.1:8765 (sim/PROTOCOL.md).

One asyncio loop does everything in order, so MuJoCo and its OpenGL context stay on one thread:
physics (wall time x speed), the scenario and its layer messages, state at 5 Hz, and JPEG frames of
the selected camera at about 20 fps.

    .venv/bin/python server.py [--host 127.0.0.1] [--port 8765] [--auto] [--db data/site.db | --no-db]

Every run is recorded live in SQLite (store.py, default sim/data/site.db). Clients can ask for the
history: {"cmd":"history"}, {"cmd":"history_run","id":N}, {"cmd":"lot_trace","batch":"L2402-11"}.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from websockets.asyncio.server import broadcast, serve

from render import Cameras
from scenario import Scenario
from store import DEFAULT_DB, Store

FPS = 20
HERE = os.path.dirname(os.path.abspath(__file__))
STATE_HZ = 5


class SimServer:
    def __init__(self, auto=False, db=DEFAULT_DB):
        self.sc = Scenario()
        self.sc.auto = auto
        self.store = Store(db, source="server").attach(self.sc) if db else None
        self.cams = Cameras(self.sc.world, 960, 540)
        self.clients = set()
        self.erpnext_url = os.environ.get("ISPE_ERPNEXT_URL")
        if self.erpnext_url:
            from erpnext_bridge import mirror

            self.erpnext_mirror = mirror
            self.erpnext_worker = ThreadPoolExecutor(max_workers=1)
            self.erpnext_run = uuid4().hex
            self.sc.bus.sinks.append(self._mirror_erpnext)

    def _mirror_erpnext(self, message):
        connection = message.get("conn")
        if connection == "C01":
            self.erpnext_run = uuid4().hex
        if connection in ("C01", "C33"):
            self.erpnext_worker.submit(
                self.erpnext_mirror, self.erpnext_url, self.erpnext_run, connection, message["payload"]
            )

    def state(self):
        st = self.sc.state()
        st["history"] = ({"recording": self.store.run_id is not None and not self.store.closed,
                          "runId": self.store.run_id, "db": os.path.relpath(self.store.path, HERE)}
                         if self.store else {"recording": False, "runId": None, "db": None})
        return st

    def history(self, cmd):
        """Answers history queries; returns the reply object, or None if cmd is not a history query."""
        c = cmd.get("cmd")
        if c not in ("history", "history_run", "lot_trace"):
            return None
        if not self.store:
            return {"type": "error", "message": "history is off (server started with --no-db)"}
        self.store.commit()
        if c == "history":
            return {"type": "history", "runs": self.store.runs(int(cmd.get("limit", 50)))}
        if c == "history_run":
            rec = self.store.run_record(int(cmd.get("id", 0)))
            if not rec["run"]:
                return {"type": "error", "message": f"no run {cmd.get('id')}"}
            return {"type": "history_run", **rec}
        return {"type": "lot_trace", **self.store.lot_trace(str(cmd.get("batch", "")))}

    def _send_json(self, obj):
        if self.clients:
            broadcast(self.clients, json.dumps(obj, ensure_ascii=False, separators=(",", ":")))

    async def handler(self, ws):
        self.clients.add(ws)
        try:
            await ws.send(json.dumps(self.sc.hello(), ensure_ascii=False))
            await ws.send(json.dumps(self.state(), ensure_ascii=False))
            async for raw in ws:
                if isinstance(raw, bytes):
                    continue
                try:
                    cmd = json.loads(raw)
                    if not isinstance(cmd, dict):
                        raise ValueError("command must be a JSON object")
                except ValueError as e:
                    await ws.send(json.dumps({"type": "error", "message": f"bad command: {e}"}))
                    continue
                reply = self.history(cmd)
                if reply is not None:
                    await ws.send(json.dumps(reply, ensure_ascii=False, separators=(",", ":")))
                    continue
                if cmd.get("cmd") == "reset":
                    self.sc.reset()
                    self.cams.reset()
                    err = None
                else:
                    err = self.sc.command(cmd)
                if err:
                    await ws.send(json.dumps({"type": "error", "message": err}))
                else:
                    self._flush()
                    self._send_json(self.state())
        finally:
            self.clients.discard(ws)

    def _flush(self):
        for m in self.sc.bus.drain():
            self._send_json(m)

    async def loop(self):
        last = time.perf_counter()
        next_frame = next_state = last
        acc = 0.0
        while True:
            now = time.perf_counter()
            acc += min(now - last, 0.1) * self.sc.speed
            last = now
            n = int(acc / 0.01)
            if n:
                acc -= n * 0.01
                self.sc.step(n * 0.01)
                self.cams.update(n * 0.01)
            self._flush()
            if now >= next_state:
                next_state = max(next_state + 1.0 / STATE_HZ, now - 0.5 / STATE_HZ)
                self._send_json(self.state())
            if self.store:
                self.store.commit_if_due()
            if now >= next_frame:
                next_frame = max(next_frame + 1.0 / FPS, now - 0.5 / FPS)
                if self.clients:
                    broadcast(self.clients, self.cams.jpeg(self.sc.camera, quality=78))
            await asyncio.sleep(0.004)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--auto", action="store_true", help="start in auto mode (signatures after 3 s)")
    ap.add_argument("--db", default=DEFAULT_DB, help="SQLite history database (default sim/data/site.db)")
    ap.add_argument("--no-db", action="store_true", help="do not record runs")
    args = ap.parse_args()
    srv = SimServer(auto=args.auto, db=None if args.no_db else args.db)
    async with serve(srv.handler, args.host, args.port, max_size=2 ** 20):
        print(f"sim server on ws://{args.host}:{args.port}  (cameras: {', '.join(srv.sc.hello()['cameras'])})", flush=True)
        print(f"recording runs to {srv.store.path}" if srv.store else "history off", flush=True)
        try:
            await srv.loop()
        finally:
            if srv.store:
                srv.store.end_run("aborted") if srv.store.run_id and not srv.store.closed else None
                srv.store.close()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
