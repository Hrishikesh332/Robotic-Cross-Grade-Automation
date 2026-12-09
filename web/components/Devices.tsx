"use client";

import { useState, type ReactNode } from "react";

// Device mock-ups stay light in both themes: they depict real handheld screens.

export function Phone({ time, place, children }: { time: string; place: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[320px] rounded-[34px] border-[8px] border-[#17191a] bg-white p-4 text-[#111] shadow-[0_20px_50px_-20px_rgba(0,0,0,.35)]">
      <div className="mb-3 flex justify-between px-1 text-[11px] font-medium text-[#555]">
        <span>{time}</span>
        <span>{place}</span>
      </div>
      {children}
    </div>
  );
}

export function Check({ label, value, ok = true }: { label: string; value: string; ok?: boolean }) {
  return (
    <li className="flex items-baseline gap-2 border-b border-[#eee] py-2 text-[13px]">
      <span className="flex-1">{label}</span>
      <span className="font-medium">{value}</span>
      <span className={ok ? "text-[#0b8a5a]" : "text-[#a10e26]"}>{ok ? "✓" : "!"}</span>
    </li>
  );
}

export function PhoneHead({ title, cp }: { title: string; cp: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-[#eee] pb-2">
      <b className="text-[17px]">{title}</b>
      <span className="text-[11px] text-[#666]">Checkpoint {cp}</span>
    </div>
  );
}

export function ReleaseHandheld() {
  const [signed, setSigned] = useState(false);
  return (
    <Phone time="13:30" place="Warehouse handheld">
      <PhoneHead title="Release cart" cp="1a" />
      <div className="mt-3 rounded-xl bg-[#f4f5f3] p-3 text-[13px]">
        <div className="font-mono text-lg font-semibold">TO-004181</div>
        <div>Staging 2 of 3, process order 24-117</div>
        <div className="text-[#555]">Kardex pick station to airlock MAL-2, then Line 2</div>
        <span className="mt-2 inline-block rounded-full bg-[#ebe8e0] px-2.5 py-0.5 text-[11px] font-medium">P2, needed by 14:00</span>
      </div>
      <ul className="mt-2">
        <Check label="Cart CART-W-07, seal T-77104" value="scanned" />
        <Check label="Lots scanned" value="2 of 2" />
        <Check label="Lot status" value="released" />
        <Check label="FEFO order" value="kept" />
      </ul>
      {signed ? (
        <div className="mt-4 rounded-xl bg-[#e3f3ec] p-3 text-center text-[13px] text-[#0b6b47] motion-safe:animate-[fade_.25s_ease-out]">
          <b className="block">Released at 13:31:07</b>
          Signature stored in WMS. “departing” event published. YUMI-MOMA-1 is leaving.
          <button type="button" onClick={() => setSigned(false)} className="mt-2 block w-full text-[12px] underline">Reset demo</button>
        </div>
      ) : (
        <button type="button" onClick={() => setSigned(true)} className="mt-4 w-full rounded-xl bg-[#0b8a5a] py-3.5 font-semibold text-white active:scale-[.99]">
          Sign and release
        </button>
      )}
      <p className="mt-2 text-center text-[11px] text-[#777]">The YuMi MoMa at the Kardex leaves when you sign.</p>
    </Phone>
  );
}

export function AcceptHandheld() {
  const [state, setState] = useState<"open" | "accepted" | "rejected">("open");
  return (
    <Phone time="13:52" place="Line 2 handheld">
      <PhoneHead title="Accept at the line" cp="1c" />
      <div className="mt-3 rounded-xl bg-[#f4f5f3] p-3 text-[13px]">
        <div className="font-mono text-lg font-semibold">TO-004182</div>
        <div>Process order 24-117, staging 2 of 3</div>
        <div className="text-[#555]">Arrived 13:51 on STERIMOVE-1, cart CART-D-03</div>
        <span className="mt-2 inline-block rounded-full bg-[#ebe8e0] px-2.5 py-0.5 text-[11px] font-medium">P2, needed by 14:00</span>
      </div>
      <ul className="mt-2">
        <Check label="Seal T-77104" value="intact" />
        <Check label="Lots L2410-05, L2402-11" value="released" />
        <Check label="Airlock cycle (1b)" value="passed" />
        <Check label="Out of storage, limit 240 min" value="21 min" />
      </ul>
      {state === "open" ? (
        <>
          <button type="button" onClick={() => setState("accepted")} className="mt-4 w-full rounded-xl bg-[#0b8a5a] py-3.5 font-semibold text-white">
            Accept and sign
          </button>
          <button type="button" onClick={() => setState("rejected")} className="mt-2 w-full rounded-xl border border-[#111] py-3 text-[14px] font-medium">
            Reject with reason
          </button>
        </>
      ) : (
        <div
          className={`mt-4 rounded-xl p-3 text-center text-[13px] motion-safe:animate-[fade_.25s_ease-out] ${
            state === "accepted" ? "bg-[#e3f3ec] text-[#0b6b47]" : "bg-[#fdecef] text-[#a10e26]"
          }`}
        >
          <b className="block">{state === "accepted" ? "Accepted and signed in MES" : "Rejected, warehouse lead notified"}</b>
          {state === "accepted" ? "Handover 1 closed. WMS moves the stock to line-side." : "The cart returns on the returns route; QA decides on a deviation."}
          <button type="button" onClick={() => setState("open")} className="mt-2 block w-full text-[12px] underline">Reset demo</button>
        </div>
      )}
    </Phone>
  );
}

const ORDERS = [
  ["TO-004184", "Sample", "P1", "In transit, 2a → 2b", "ETA 6 min"],
  ["TO-004183", "Materials", "P2", "At airlock 1b", "Due 14:10"],
  ["TO-004180", "Return", "P4", "Queued", "When idle"],
  ["TO-004178", "Materials", "P2", "Accepted at 1c", "Closed"],
];

export function FlowBoard() {
  return (
    <div className="rounded-[22px] border-[8px] border-[#17191a] bg-white p-5 text-[#111] shadow-[0_20px_50px_-20px_rgba(0,0,0,.35)]">
      <div className="mb-3 flex justify-between text-[11px] font-medium text-[#555]">
        <span>13:40</span>
        <span>Control room</span>
      </div>
      <div className="flex items-baseline justify-between border-b border-[#eee] pb-2">
        <b className="text-[17px]">Flow board, day shift</b>
        <span className="text-[12px] text-[#666]">14 open, 2 exceptions</span>
      </div>
      <div className="mt-3 space-y-2">
        <div className="rounded-xl border border-[#f1c3cd] bg-[#fdf0f3] p-3 text-[13px]">
          <div className="flex items-baseline justify-between gap-2">
            <b className="whitespace-nowrap">TO-004181</b>
            <span className="text-[12px] font-semibold text-[#a10e26]">Diverted</span>
          </div>
          <div>Materials, Line 2</div>
          <div className="text-[#555]">Lot L2402-11 put on hold by QA. YuMi MoMa diverted to quarantine point Q1. Re-kit started.</div>
        </div>
        <div className="rounded-xl border border-[#e4e1d8] bg-[#f6f5f0] p-3 text-[13px]">
          <div className="flex items-baseline justify-between gap-2">
            <b className="whitespace-nowrap">TO-004176</b>
            <span className="text-[12px] font-semibold text-[#4d4b42]">Escalated</span>
          </div>
          <div>Materials, Line 3</div>
          <div className="text-[#555]">Not accepted at line-side for 12 min. Line lead notified.</div>
        </div>
      </div>
      {/* A stacked list, not a five-column table, so the board reads in a narrow column too. */}
      <ul className="mt-3 divide-y divide-[#eee] text-[13px]">
        {ORDERS.map((r) => (
          <li key={r[0]} className="py-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="whitespace-nowrap font-mono font-medium">{r[0]}</span>
              <span className={`font-semibold ${r[2] === "P1" ? "text-[#c8102e]" : "text-[#555]"}`}>{r[2]}</span>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[#555]">
              <span>
                {r[1]}, {r[3]}
              </span>
              <span className="whitespace-nowrap">{r[4]}</span>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-1.5 text-[12px] font-medium">
        {["7 robots, 2 vendors", "5 busy", "1 charging", "1 idle", "1 person carrier"].map((t) => (
          <span key={t} className="rounded-full bg-[#f4f5f3] px-2.5 py-1">{t}</span>
        ))}
      </div>
    </div>
  );
}
