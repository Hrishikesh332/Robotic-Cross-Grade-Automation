"use client";

import { useSim } from "@/components/sim/SimProvider";
import { Progress, type Tone } from "@/components/app/atoms";
import { Tile } from "@/components/site/parts";
import { ACTIONS, CHAIN } from "@/lib/sim";

const isDone = (s?: string) => s === "done" || s === "signed";

/** Who holds the kit and the sample right now, read from the signed handovers. */
export function CustodySummary() {
  const { sim, custody, runFired } = useSim();
  const cps = sim?.checkpoints ?? {};
  const done = CHAIN.filter((c) => isDone(cps[c.cp])).length;
  const waiting = sim?.awaiting?.[0];
  const held = custody.some((c) => c.checkpoint === "hold") || sim?.phase === "diverting" || sim?.phase === "await_quarantine" || sim?.outcome === "diverted" || sim?.outcome === "blocked";
  const gate = sim?.dispatchBlock;

  let kit: { v: string; hint: string; tone: Tone };
  if (held) kit = { v: isDone(cps.Q1) || runFired.has("A9") || runFired.has("D8") ? "Quarantine Q1" : "Diverting to Q1",
    hint: gate ? `1a blocked, ${gate.units.join(", ")} failed ${gate.rules.join(", ")}; EWM blocks the unit` : "L2402-11 on QA hold; EWM blocks the stock", tone: "alert" };
  else if (isDone(cps["1c"])) kit = { v: "Line 2", hint: "Accepted at 1c by the line operator, MES", tone: "ok" };
  else if (isDone(cps["1a"])) kit = { v: "Carrier", hint: isDone(cps["1b"]) ? "Sterimove after airlock cycle 1b" : "YuMi MoMa to airlock MAL-2", tone: "transfer" };
  else kit = { v: "Warehouse", hint: "EWM, until 1a is signed", tone: "neutral" };

  let sample: { v: string; hint: string; tone: Tone };
  if (isDone(cps["3"])) sample = { v: "Result approved", hint: "QC reviewer signed 3 in LIMS", tone: "ok" };
  else if (isDone(cps["2b"])) sample = { v: "QC lab", hint: "Accepted at 2b; the lab clock runs", tone: "accent" };
  else if (isDone(cps["2a"])) sample = { v: "Carrier", hint: "Sterimove to QC-AL, sealed box T-77120", tone: "transfer" };
  else sample = { v: "Not taken", hint: "Line 2 takes it during production", tone: "neutral" };

  const who = waiting ? ACTIONS[waiting.checkpoint] : undefined;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
        <Tile label="Kit 2 of 3 is with" value={kit.v} tone={kit.tone} hint={kit.hint} />
        <Tile label="Sample S-24117-012 is with" value={sample.v} tone={sample.tone} hint={sample.hint} />
        <Tile
          label="Waiting on"
          value={waiting ? waiting.checkpoint : sim?.phase === "closed" ? "Nobody" : "Robots"}
          tone={waiting ? "warn" : "neutral"}
          hint={waiting ? `${waiting.role ?? who?.role ?? ""}${who ? ` in ${who.system}` : ""}` : sim?.phase === "closed" ? "Run closed" : "No signature needed right now"}
        />
        {custody.length > 0 && <Tile label="EPCIS events" value={custody.length} tone="transfer" hint="Published on the event backbone" />}
      </div>
      <div className="rounded-xl border border-line bg-bg px-4 py-2.5">
        <Progress done={done} total={CHAIN.length} label="Handovers in this run" tone={held ? "alert" : done === CHAIN.length ? "ok" : "accent"} />
      </div>
    </div>
  );
}
