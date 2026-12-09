"use client";

import { Card, Chip, ConnLink } from "@/components/app/atoms";
import { SourceTag } from "@/components/site/parts";
import { MASTER_RECIPE } from "@/lib/site";
import { PEOPLE, PHASE_BY_ID, RULE, SEVERITY, useMes, wall } from "@/components/mes/shared";
import { useSim } from "@/components/sim/SimProvider";

const MR = MASTER_RECIPE;

/**
 * Review by exception (GAMP 5, 2nd ed.): MES runs the rules over every entry as it is recorded.
 * The supervisor reads what the rules flag, not 36 phases, and signs BR with its meaning.
 */
export function Review() {
  const mes = useMes();
  const rules = mes?.rbe.rules;
  const ex = mes?.exceptions ?? [];
  const attention = ex.filter((e) => e.severity !== "note");
  const notes = ex.filter((e) => e.severity === "note");
  const open = MR.unitProcedures
    .flatMap((u) => u.operations.flatMap((o) => o.phases))
    .filter((p) => mes?.phases[p.id]?.s === "open");
  // Before the order runs, a rule that "passes" over zero entries says nothing: show what each rule checks instead.
  const idle = !mes || mes.state === "idle";

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card title="Review rules" aside={rules && !idle ? `${rules.filter((r) => r.status === "pass").length} of ${rules.length} pass` : undefined} pad={false}>
          <ul className="divide-y divide-line">
            {MR.reviewRules.map((r) => {
              const live = idle ? undefined : rules?.find((x) => x.id === r.id);
              const st = live ? RULE[live.status] : undefined;
              return (
                <li key={r.id} className="grid gap-x-3 px-4 py-2.5 text-[13px] sm:grid-cols-[3rem_minmax(0,1fr)_auto]">
                  <span className="font-mono text-xs text-muted">{r.id}</span>
                  <span className="min-w-0">
                    <span className="font-medium">{r.title}</span>
                    {r.basis && <span className="ml-1.5 align-middle"><SourceTag id={r.basis} /></span>}
                    <span className="block text-xs text-muted">{live?.text ?? r.text}</span>
                  </span>
                  <span className="sm:text-right">{st && <Chip tone={st.tone}>{st.label}</Chip>}</span>
                </li>
              );
            })}
          </ul>
        </Card>
        <div className="space-y-4">
          <Card title="Signature" aside={<ConnLink id="M08" />}>
            {mes?.review?.status === "signed" ? (
              <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-y-1.5 text-[13px]">
                <dt className="text-muted">Signed by</dt>
                <dd>
                  <span className="font-mono">{mes.review.by}</span> <span className="ml-1 text-muted">({PEOPLE[mes.review.by ?? ""]})</span>
                </dd>
                <dt className="text-muted">Meaning</dt>
                <dd>{mes.review.meaning}</dd>
                <dt className="text-muted">Time</dt>
                <dd className="tnum font-mono">{wall(mes.review.t)}</dd>
                <dt className="text-muted">Then</dt>
                <dd>
                  Quantity and yield to ERP <ConnLink id="M09" />. QA disposition and QP certification follow (Annex 16).
                </dd>
              </dl>
            ) : (
              <p className="text-[13px] text-muted">The production supervisor signs BR after reconciliation.</p>
            )}
          </Card>
          <Release />
          {open.length > 0 && (
          <Card title="Open for QA" aside={<span className="tnum">{open.length}</span>}>
              <ul className="space-y-1.5 text-[13px]">
                {open.map((p) => (
                  <li key={p.id}>
                    <span className="mr-1.5 font-mono text-[11px] text-muted">{p.id}</span>
                    <span className="font-medium">{p.title}</span>
                    <span className="block text-xs text-muted">{mes?.phases[p.id]?.note}</span>
                  </li>
                ))}
              </ul>
          </Card>
          )}
        </div>
      </div>

      {attention.length > 0 && (
        <Card title="Exceptions and deviations" aside={<span className="tnum">{attention.length}</span>} pad={false}>
          <ExList items={attention} />
        </Card>
      )}
      {notes.length > 0 && (
        <Card title="Notes for the reviewer" aside={<span className="tnum">{notes.length}</span>} pad={false}>
          <ExList items={notes} />
        </Card>
      )}

      <Card title="What the record holds, by requirement" pad={false}>
        <ul className="divide-y divide-line">
          {MR.recordContents.map((r) => (
            <li key={r.ref} className={`grid gap-x-4 px-4 py-2 text-[13px] sm:grid-cols-[12rem_minmax(0,1fr)_minmax(0,1fr)] ${r.ref === "Added here" ? "bg-transfer-soft/50" : ""}`}>
              <span className={`text-xs ${r.ref === "Added here" ? "font-semibold text-transfer" : "font-mono text-muted"}`}>{r.ref}</span>
              <span>{r.item}</span>
              <span className="text-muted">{r.where}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/**
 * The release section of the record (EU GMP Annex 16): QA's disposition, then the QP's certification, and the
 * batch status ERP got from QMS. Release needs every review rule to pass and no deviation open.
 */
function Release() {
  const mes = useMes();
  const { sim } = useSim();
  const d = mes?.disposition;
  const c = mes?.certification;
  const batch = sim?.erp?.productBatch;
  const waiting = sim?.awaiting?.find((a) => a.checkpoint === "QA" || a.checkpoint === "QP");
  return (
    <Card
      title="Batch release"
      aside={d ? <Chip tone={d.status === "released" ? (c ? "ok" : "warn") : "alert"}>{d.status === "released" ? (c ? "Certified" : "Released by QA") : "On hold"}</Chip> : <ConnLink id="M13" />}
    >
      {d ? (
        <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-y-1.5 text-[13px]">
          <dt className="text-muted">Disposition</dt>
          <dd>
            <span className="font-mono">{d.by}</span> <span className="ml-1 text-muted">({PEOPLE[d.by ?? ""] ?? "QA"})</span>
            <span className="tnum ml-2 font-mono text-xs text-muted">{wall(d.t)}</span>
            <span className="block text-xs text-muted">{d.meaning}</span>
          </dd>
          {d.status === "on hold" && (d.reasons?.length ?? 0) > 0 && (
            <>
              <dt className="text-muted">Why on hold</dt>
              <dd>
                <ul className="space-y-0.5 text-xs">
                  {d.reasons!.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </dd>
            </>
          )}
          <dt className="text-muted">Certification</dt>
          <dd>
            {c ? (
              <>
                <span className="font-mono">{c.by}</span> <span className="ml-1 text-muted">({PEOPLE[c.by ?? ""] ?? "QP"})</span>
                <span className="tnum ml-2 font-mono text-xs text-muted">{wall(c.t)}</span>
                <span className="block text-xs text-muted">QP register {c.register} <ConnLink id="M15" /></span>
              </>
            ) : d.status === "on hold" ? (
              <span className="text-muted">Not asked while the batch is on hold</span>
            ) : (
              <span className="text-muted">Waiting for the Qualified Person</span>
            )}
          </dd>
          {batch && (
            <>
              <dt className="text-muted">In ERP</dt>
              <dd>
                Batch {batch.batch} {batch.status} <ConnLink id="M16" />
              </dd>
            </>
          )}
        </dl>
      ) : (
        <p className="text-[13px] text-muted">
          {waiting
            ? "QA reviews what the rules found and signs the disposition in the cockpit."
            : "After BR and the last lab result, QA signs the disposition. Release needs every rule to pass and no deviation open; then the Qualified Person certifies the batch."}
        </p>
      )}
    </Card>
  );
}

function ExList({ items }: { items: { id: string; phase: string; severity: string; title: string; text: string; ref?: string | null; status: string; t: number }[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((e) => {
        const sev = SEVERITY[e.severity] ?? SEVERITY.note;
        const ph = PHASE_BY_ID.get(e.phase)?.ph;
        return (
          <li key={e.id} className="grid gap-x-4 gap-y-1 px-4 py-2.5 text-[13px] sm:grid-cols-[4rem_minmax(0,1fr)_auto]">
            <span className="font-mono text-xs text-muted">{e.id}</span>
            <span className="min-w-0">
              <span className="font-medium">{e.title}</span>
              <span className="block text-xs text-muted">{e.text}</span>
              <span className="mt-0.5 block text-xs text-faint">
                {ph ? `${ph.id} ${ph.title}` : e.phase}
                <span className="tnum ml-2">{wall(e.t)}</span>
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-1.5 sm:justify-end">
              <Chip tone={sev.tone}>{sev.label}</Chip>
              {e.ref && <ConnLink id={e.ref} always />}
              <Chip tone={e.status === "open" ? "warn" : "neutral"}>{e.status}</Chip>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
