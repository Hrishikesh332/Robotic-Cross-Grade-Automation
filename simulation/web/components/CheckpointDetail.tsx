import Link from "next/link";
import type { Checkpoint } from "@/lib/content";
import { AreaLabel, CheckpointBadge } from "@/components/ui";

const SIGNED_BY_WAREHOUSE = new Set(["1a", "Rb"]);

export function CheckpointDetail({ cp }: { cp: Checkpoint }) {
  return (
    <div
      key={cp.id}
      className="grid gap-8 rounded-xl border border-line p-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] motion-safe:animate-[fade_.25s_ease-out]"
    >
      <div>
        <div className="flex items-center gap-4">
          <CheckpointBadge id={cp.id} signed={SIGNED_BY_WAREHOUSE.has(cp.id)} automated={cp.automated} />
          <div>
            <h3 className="text-xl font-semibold tracking-tight">{cp.name}</h3>
            <p className="text-sm text-muted">{cp.where}</p>
          </div>
        </div>
        <dl className="mt-6 space-y-3 text-sm">
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 text-muted">Area</dt>
            <dd><AreaLabel area={cp.area} /></dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 text-muted">{cp.automated ? "Recorded" : "Signs"}</dt>
            <dd>{cp.signer}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 text-muted">Handover</dt>
            <dd>
              <Link href={`/handovers#h${cp.handover}`} className="underline decoration-line underline-offset-4 hover:decoration-ink">
                Handover {cp.handover} →
              </Link>
            </dd>
          </div>
        </dl>
      </div>
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted">{cp.automated ? "Checked by the cycle" : "Checked before signing"}</p>
        <ul className="mt-3 space-y-2">
          {cp.checks.map((c) => (
            <li key={c} className="flex items-start gap-3">
              <svg aria-hidden viewBox="0 0 16 16" className="mt-1 size-4 shrink-0 text-accent">
                <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{c}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-xs font-medium uppercase tracking-[0.12em] text-muted">On the backbone and in the record</p>
        <p className="mt-2 text-muted">{cp.record}</p>
      </div>
    </div>
  );
}
