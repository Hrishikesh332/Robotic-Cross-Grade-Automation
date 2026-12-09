"""WebSocket server for the Next.js app: ws://127.0.0.1:8765 (sim/PROTOCOL.md).

One asyncio loop does everything in order, so MuJoCo and its OpenGL context stay on one thread:
physics (wall time x speed), the scenario and its layer messages, state at 5 Hz, and JPEG frames of
the selected camera at up to 20 fps.

    .venv/bin/python server.py [--host 127.0.0.1] [--port 8765] [--auto] [--db data/site.db | --no-db] [--origin URL]

Only web pages served from this machine may connect; add others with --origin.

Every run is recorded live in SQLite (store.py, default sim/data/site.db). Clients can ask for the
history: {"cmd":"history"}, {"cmd":"history_run","id":N}, {"cmd":"lot_trace","batch":"L2402-11"}.
The Admin page asks {"cmd":"admin"} (users, signing rights, training, stored runs), {"cmd":"export_run","id":N}
and {"cmd":"delete_run","id":N,"confirm":N,"user":"admin-001"}; the super admin changes access with
{"cmd":"access_change","action":"deactivate"|"activate"|"train","user":"line-op-022","course":"SOP-…","by":"admin-001"}.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import time

from websockets.asyncio.server import broadcast, serve
from websockets.exceptions import ConnectionClosed

from render import Cameras
from scenario import Scenario
from layers import iso
from store import DEFAULT_DB, Store

FPS = 20
HERE = os.path.dirname(os.path.abspath(__file__))
STATE_HZ = 5
# Browser pages allowed to connect: ones served from this machine. None admits clients that send no
# Origin header (scripts and tests), which web pages cannot do.
LOCAL_ORIGINS = [None, re.compile(r"https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?")]


REMOTE_BLOCKED = ("delete_run", "access_change")   # destructive Admin commands, refused for tunnelled clients


class SimServer:
    def __init__(self, auto=False, db=DEFAULT_DB):
        self.sc = Scenario()
        self.sc.auto = auto
        self.store = Store(db, source="server").attach(self.sc) if db else None
        self.cams = Cameras(self.sc.world)
        self.clients = set()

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

    def admin(self, cmd):
        """Answers Admin queries; returns the reply object, or None if cmd is not one."""
        c = cmd.get("cmd")
        if c not in ("admin", "export_run", "delete_run", "access_change"):
            return None
        if c == "access_change":     # without a database the change lives in memory until the server stops
            args = (cmd.get("by"), cmd.get("action"), cmd.get("user"), cmd.get("course"))
            err, rec = (self.store.change_access(*args) if self.store
                        else self.sc.access.change(*args, on=iso(self.sc.t)[:10]))
            if err:
                return {"type": "error", "reply": c, "message": err}
            return {"type": "access_change", "action": cmd.get("action"), "by": cmd.get("by"), **rec}
        if c == "admin":
            if not self.store:      # no database: the rights the scenario checks, and no stored runs
                return {"type": "admin", **self.sc.access.snapshot(iso(self.sc.t)[:10]), "runs": [], "refused": [], "log": [], "db": None}
            self.store.commit()
            return {"type": "admin", **self.store.admin()}
        if not self.store:
            return {"type": "error", "reply": c, "message": "no database, the server was started with --no-db"}
        try:
            rid = int(cmd.get("id"))
        except (TypeError, ValueError):
            return {"type": "error", "reply": c, "message": f"{c} needs a run id"}
        if c == "export_run":
            rec = self.store.export_run(rid)
            if rec is None:
                return {"type": "error", "reply": c, "message": f"no run {rid} to export"}
            return {"type": "export_run", "id": rid, **rec}
        if cmd.get("confirm") != rid:
            return {"type": "error", "reply": c, "message": f"delete_run needs confirm set to {rid}"}
        err, counts = self.store.delete_run(rid, cmd.get("user"))
        if err:
            return {"type": "error", "reply": c, "message": err}
        return {"type": "delete_run", "id": rid, "deleted": counts, "rows": sum(counts.values())}

    def _send_json(self, obj):
        if self.clients:
            broadcast(self.clients, json.dumps(obj, ensure_ascii=False, separators=(",", ":")))

    async def handler(self, ws):
        # A tunnel (ngrok) connects from this machine but adds X-Forwarded-For: treat that client as remote.
        remote = "X-Forwarded-For" in ws.request.headers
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
                    await ws.send(json.dumps({"type": "error", "message": f"bad command, {getattr(e, 'msg', e)}"}))
                    continue
                if remote and cmd.get("cmd") in REMOTE_BLOCKED:     # reached through a tunnel: no destructive admin
                    await ws.send(json.dumps({"type": "error", "reply": cmd.get("cmd"),
                                              "message": "this command is only allowed from the server machine"}))
                    continue
                reply = self.history(cmd)
                if reply is None:
                    reply = self.admin(cmd)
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
                    out = {"type": "error", "message": err}
                    if self.sc.refusal:     # a signature the access check refused: who, which checkpoint
                        out["refused"] = self.sc.refusal
                    await ws.send(json.dumps(out, ensure_ascii=False))
                    if self.sc.refusal and self.store:
                        self.store.commit()
                else:
                    self._flush()
                    self._send_json(self.state())
        except ConnectionClosed:
            pass                # a browser tab closed or reloaded: not an error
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
                self.cams.update(n * 0.01, self.sc, view_dt=n * 0.01 / self.sc.speed)
            self._flush()
            if now >= next_state:
                next_state = max(next_state + 1.0 / STATE_HZ, now - 0.5 / STATE_HZ)
                self._send_json(self.state())
            if self.store:
                self.store.commit_if_due()
            if now >= next_frame:
                next_frame = max(next_frame + 1.0 / FPS, now - 0.5 / FPS)
                if self.clients:
                    broadcast(self.clients, self.cams.jpeg(self.sc.camera))
            await asyncio.sleep(0.004)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--auto", action="store_true", help="start in auto mode (signatures after 3 s)")
    ap.add_argument("--db", default=DEFAULT_DB, help="SQLite history database (default sim/data/site.db)")
    ap.add_argument("--no-db", action="store_true", help="do not record runs")
    ap.add_argument("--origin", action="append", default=[], help="extra web origin to allow, e.g. http://192.168.1.5:3000")
    args = ap.parse_args()
    srv = SimServer(auto=args.auto, db=None if args.no_db else args.db)
    async with serve(srv.handler, args.host, args.port, max_size=2 ** 20, origins=LOCAL_ORIGINS + args.origin):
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
