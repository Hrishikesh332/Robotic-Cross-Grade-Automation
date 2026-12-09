"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, Empty, ObjectHeader, type Tone } from "@/components/app/atoms";
import { useEscape } from "@/components/app/details";
import { Icon } from "@/components/app/Icon";
import { ObjectTabs, Table } from "@/components/systems/parts";
import {
  ADMIN_ROLE,
  type AccessChange,
  type AdminData,
  type AdminLogDetail,
  type AdminRun,
  type AdminTraining,
  type AdminUser,
  type TrainingState,
} from "@/lib/access";
import { CHECKPOINT_DEFS, CHECKPOINT_GROUPS, CODE_KEY, cpDef, cpLabel } from "@/lib/checkpoints";

// ---------- Helpers ----------

const fmtWhen = (s?: string | null) => {
  if (!s) return "–";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};
const fmtBytes = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`);
const fmtN = (n: number) => n.toLocaleString("en-US");

const TRAINING: Record<TrainingState | "missing", { tone: Tone; label: string }> = {
  missing: { tone: "alert", label: "Missing" },
  valid: { tone: "ok", label: "Valid" },
  expiring: { tone: "warn", label: "Expiring" },
  expired: { tone: "alert", label: "Expired" },
};
const OUTCOME: Record<string, Tone> = { delivered: "ok", diverted: "alert", rejected: "alert", aborted: "neutral" };

function TrainingChip({ state }: { state: TrainingState | "missing" | null }) {
  if (!state) return <span className="text-faint">–</span>;
  return <Chip tone={TRAINING[state].tone}>{TRAINING[state].label}</Chip>;
}

function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs">{children}</span>;
}

/** Checkpoints as small boxes; ones the user may not sign today are struck through. */
function Cps({ ids, allowed }: { ids: string[]; allowed?: string[] }) {
  if (!ids.length) return <span className="text-faint">–</span>;
  return (
    <span className="inline-flex gap-1">
      {ids.map((cp) => {
        const ok = !allowed || allowed.includes(cp);
        return (
          <span
            key={cp}
            title={ok ? cpLabel(cp) : `${cpLabel(cp)}. Not allowed now`}
            className={`rounded px-1.5 py-px font-mono text-[11px] font-medium ${ok ? "bg-surface-2 text-ink" : "bg-alert-soft text-alert line-through"}`}
          >
            {cp}
          </span>
        );
      })}
    </span>
  );
}

// ---------- Data ----------

function useAdmin() {
  const { connected, request, sim } = useSim();
  const [data, setData] = useState<AdminData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const runId = sim?.history?.runId;
  const recording = sim?.history?.recording;
  const phase = sim?.phase;

  const load = useCallback(() => {
    request<AdminData>({ cmd: "admin" }, "admin")
      .then((d) => {
        setData(d);
        setErr(null);
      })
      .catch((e: Error) => setErr(e.message));
  }, [request]);

  useEffect(() => {
    if (connected) load();
  }, [connected, load, runId, recording, phase]);

  return { connected, data, err, load };
}

// ---------- Page ----------

type Notice = { tone: Tone; text: string };

/** One access change in words, for the notice after it and for the admin log. */
function changeText(action: string, who: string, d: AdminLogDetail) {
  if (action === "deactivate") return `${who} deactivated`;
  if (action === "activate") return `${who} reactivated`;
  if (action === "train") return `${who} trained on ${d.course}, valid until ${d.validUntil}`;
  return action;
}

export function Admin() {
  const { connected, data, err, load } = useAdmin();
  const { request } = useSim();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirm, setConfirm] = useState<AdminUser | null>(null);

  if (!connected) return null;      // the page shows the offline note
  if (err && !data) return <Empty>{err}</Empty>;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;

  const active = data.users.filter((u) => u.active).length;
  const expiring = data.training.filter((t) => t.state === "expiring").length;
  const expired = data.training.filter((t) => t.state === "expired").length;
  // The page acts as the site's one super admin. Sign-in is simulated, as for every signature.
  const me = data.users.find((u) => u.admin && u.active) ?? null;
  const name = (id?: string | null) => data.users.find((u) => u.id === id)?.name ?? id ?? "–";

  const change = (action: AccessChange, user: string, course?: string) =>
    me
      ? request<AdminLogDetail>({ cmd: "access_change", action, user, course, by: me.id }, "access_change")
          .then((r) => {
            setNotice({ tone: "ok", text: `${changeText(action, name(user), r)}. Logged in the admin log.` });
            load();
          })
          .catch((e: Error) => setNotice({ tone: "alert", text: e.message }))
      : Promise.resolve();

  return (
    <>
      <ObjectHeader
        eyebrow={`Site DE01, as of ${data.asOf}`}
        title="Access and data"
        sub={
          me
            ? `You act as ${me.name}, the super admin. You manage users, training and stored runs, and you sign no GMP record. Sign-in is simulated.`
            : "No active super admin, so nothing here can be changed."
        }
        status={
          <>
            {expired > 0 && <Chip tone="alert">{expired} expired</Chip>}
            <Chip>{data.db ? `Schema v${data.db.schemaVersion}` : "No database"}</Chip>
          </>
        }
        facts={[
          { k: "Active users", v: `${active} of ${data.users.length}` },
          { k: "Super admin", v: me ? me.name : "None" },
          { k: "Training", v: `${expiring} expiring, ${expired} expired` },
          { k: "Runs stored", v: data.db ? `${data.runs.length} runs, ${fmtBytes(data.db.bytes)}` : "–" },
        ]}
      />
      {notice && (
        <p
          role="status"
          className={`mt-4 flex items-start justify-between gap-3 rounded-lg px-4 py-2.5 text-sm ${notice.tone === "alert" ? "bg-alert-soft text-alert" : "bg-ok-soft text-ok"}`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
            ×
          </button>
        </p>
      )}
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            {
              id: "users",
              label: "Users and roles",
              count: data.users.length,
              node: <Users data={data} me={me} onToggle={(u) => (u.active ? setConfirm(u) : change("activate", u.id))} />,
            },
            { id: "rights", label: "Signing rights", node: <Rights data={data} /> },
            {
              id: "training",
              label: "Training",
              count: expiring + expired,
              node: <Training data={data} canEdit={!!me} onRenew={(t) => change("train", t.user, t.course)} />,
            },
            { id: "data", label: "Data", count: data.runs.length, node: <Data data={data} reload={load} /> },
            { id: "log", label: "Admin log", count: data.log.length, node: <Log data={data} name={name} /> },
          ]}
        />
      </div>
      {confirm && (
        <DeactivateDialog
          user={confirm}
          onClose={() => setConfirm(null)}
          onConfirm={() => change("deactivate", confirm.id).finally(() => setConfirm(null))}
        />
      )}
    </>
  );
}

// ---------- Users and roles ----------

function Users({ data, me, onToggle }: { data: AdminData; me: AdminUser | null; onToggle: (u: AdminUser) => void }) {
  const signs = (role: string) => data.checkpoints.filter((c) => data.rights.some((r) => r.role === role && r.checkpoint === c.id)).map((c) => c.id);
  return (
    <div className="space-y-4">
      <Card title="Users" aside="One person per role, and one super admin" pad={false}>
        <Table
          bare
          head={["User", "Name", "Role", "Signs", "Training", "Status", ""]}
          rows={data.users.map((u) => [
            <Mono key="id">{u.id}</Mono>,
            <span key="n">
              {u.name}
              {u.note && <span className="block text-xs text-muted">{u.note}</span>}
            </span>,
            u.roleName,
            <Cps key="cp" ids={u.checkpoints} allowed={u.active ? u.canSign : []} />,
            <TrainingChip key="t" state={u.training} />,
            u.active ? <span key="s" className="text-muted">Active</span> : <Chip key="s">Deactivated</Chip>,
            <span key="a" className="flex justify-end">
              {u.id === me?.id ? (
                <Chip tone="accent">You</Chip>
              ) : me ? (
                <button
                  onClick={() => onToggle(u)}
                  className={`rounded-md border border-line px-2 py-0.5 text-xs font-medium ${u.active ? "text-alert hover:bg-alert-soft" : "hover:bg-surface"}`}
                >
                  {u.active ? "Deactivate" : "Reactivate"}
                </button>
              ) : null}
            </span>,
          ])}
        />
      </Card>
      <Card title="Roles" aside={<span className="tnum">{data.roles.length}</span>} pad={false}>
        <Table
          bare
          head={["Role", "ID", "Area", "Users", "Signs"]}
          rows={data.roles.map((r) => [
            r.name,
            <Mono key="id">{r.id}</Mono>,
            r.area ?? "–",
            r.users,
            <Cps key="cp" ids={signs(r.id)} />,
          ])}
        />
      </Card>
    </div>
  );
}

// ---------- Signing rights ----------

function CodeBadge({ id, automated }: { id: string; automated?: boolean }) {
  return (
    <span
      className={`grid h-7 min-w-9 place-items-center self-start rounded-md px-1.5 font-mono text-[12px] font-semibold ${
        automated ? "border border-dashed border-faint text-muted" : "bg-surface-2 text-ink"
      }`}
    >
      {id}
    </span>
  );
}

/** What each code means, grouped by handover. Who may sign and the training come from the live rights table. */
function Definitions({ data }: { data: AdminData }) {
  const roleName = (id: string) => data.roles.find((r) => r.id === id)?.name ?? id;
  const known = new Set(CHECKPOINT_DEFS.map((d) => d.id));
  // A checkpoint the simulation has but this page has no words for yet still shows, with the simulation's title.
  const extra = data.checkpoints.filter((c) => !known.has(c.id));
  const groups = [
    ...CHECKPOINT_GROUPS.map((g) => ({ ...g, defs: CHECKPOINT_DEFS.filter((d) => d.group === g.id) })),
    ...(extra.length
      ? [{ id: "other", title: "Other", route: "Not described yet", defs: extra.map((c) => ({ id: c.id, name: c.title, means: "", where: "–", system: c.system ?? "–", then: "", automated: false })) }]
      : []),
  ];
  return (
    <Card title="What the checkpoints mean" aside={`${data.checkpoints.length} signed, ${CHECKPOINT_DEFS.filter((d) => d.automated).length} automatic`} pad={false}>
      <p className="border-b border-line px-4 py-3 text-[13px] leading-relaxed text-muted">{CODE_KEY}</p>
      {groups.map((g) => (
        <section key={g.id} className="border-b border-line last:border-b-0">
          <h3 className="flex flex-wrap items-baseline gap-x-2 bg-surface px-4 py-1.5 text-xs">
            <span className="font-semibold text-ink">{g.title}</span>
            <span className="text-muted">{g.route}</span>
          </h3>
          <ul className="divide-y divide-line">
            {g.defs.map((d) => {
              const rights = data.rights.filter((r) => r.checkpoint === d.id);
              const system = data.checkpoints.find((c) => c.id === d.id)?.system ?? d.system;
              return (
                <li
                  key={d.id}
                  id={`cp-${d.id}`}
                  className="grid scroll-mt-24 grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 py-3 target:bg-accent-soft md:grid-cols-[2.75rem_minmax(0,1fr)_18rem]"
                >
                  <CodeBadge id={d.id} automated={d.automated} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{d.name}</p>
                    {d.means && <p className="mt-0.5 text-[13px] leading-snug text-muted">{d.means}</p>}
                    {d.then && (
                      <p className="mt-1.5 flex items-start gap-1.5 text-xs text-muted">
                        <Icon name="arrow" className="mt-px size-3.5 shrink-0" />
                        <span>{d.then}</span>
                      </p>
                    )}
                  </div>
                  <dl className="col-start-2 grid grid-cols-[5.5rem_minmax(0,1fr)] content-start gap-x-2 gap-y-1 text-xs md:col-start-auto">
                    <dt className="text-muted">Where</dt>
                    <dd>{d.where}</dd>
                    <dt className="text-muted">{d.automated ? "Recorded in" : "Signed in"}</dt>
                    <dd>{system}</dd>
                    <dt className="text-muted">Who signs</dt>
                    <dd>
                      {d.automated ? (
                        "Nobody, the machine records it"
                      ) : rights.length ? (
                        rights.map((r) => roleName(r.role)).join(", ")
                      ) : (
                        <span className="text-alert">No role may sign it</span>
                      )}
                    </dd>
                    {!d.automated && (
                      <>
                        <dt className="text-muted">Training</dt>
                        <dd className="space-y-0.5">
                          {rights.length
                            ? rights.map((r) => (
                                <span key={r.role} className="block">
                                  {r.course ? (
                                    <>
                                      <Mono>{r.course}</Mono> <span className="text-muted">{r.courseTitle}</span>
                                    </>
                                  ) : (
                                    "None needed"
                                  )}
                                </span>
                              ))
                            : "–"}
                        </dd>
                      </>
                    )}
                  </dl>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </Card>
  );
}

function Rights({ data }: { data: AdminData }) {
  const right = (role: string, cp: string) => data.rights.find((r) => r.role === role && r.checkpoint === cp);
  return (
    <div className="space-y-4">
      <Definitions data={data} />
      <Card title="Role × checkpoint" pad={false}>
        <Table
          bare
          head={[
            "Role",
            ...data.checkpoints.map((c) => (
              <a
                key={c.id}
                href={`#cp-${c.id}`}
                title={cpDef(c.id)?.means ?? c.title}
                className="inline-flex flex-col leading-tight hover:text-accent"
              >
                <span className="font-mono font-semibold text-ink">{c.id}</span>
                <span className="max-w-[6.5rem] whitespace-normal font-normal">{cpDef(c.id)?.name ?? c.title}</span>
              </a>
            )),
          ]}
          rows={data.roles.map((r) => [
            <span key="r" className="whitespace-nowrap">
              {r.name}
            </span>,
            ...data.checkpoints.map((c) => {
              const x = right(r.id, c.id);
              return x ? (
                <span key={c.id} title={x.course ? `${x.course} ${x.courseTitle ?? ""}`.trim() : undefined} className="text-ok">
                  <Icon name="check" className="size-4" />
                  <span className="sr-only">{x.course ?? "Yes"}</span>
                </span>
              ) : (
                <span key={c.id} className="text-faint">
                  –
                </span>
              );
            }),
          ])}
        />
      </Card>
      <Card title="Refused signatures" aside={<span className="tnum">{data.refused.length}</span>} pad={false}>
        {data.refused.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted">None.</p>
        ) : (
          <Table
            bare
            head={["When", "Run", "Checkpoint", "User", "Reason"]}
            rows={data.refused.map((r) => [
              <span key="w" className="whitespace-nowrap">
                {fmtWhen(r.wall_time)}
              </span>,
              <Link key="r" href={`/history?run=${r.run_id}`} className="text-accent hover:underline">
                {r.run_id}
              </Link>,
              <Mono key="cp">{r.checkpoint}</Mono>,
              <Mono key="u">{r.user}</Mono>,
              <span key="why" className="text-muted">
                {(r.reason ?? "").replace(/^Refused[:,]?\s*/, "")}
              </span>,
            ])}
          />
        )}
      </Card>
    </div>
  );
}

// ---------- Training ----------

function Training({ data, canEdit, onRenew }: { data: AdminData; canEdit: boolean; onRenew: (t: AdminTraining) => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const left = (d: number) => (d < 0 ? `${-d} d ago` : `${d} d`);
  const months = (id: string) => data.courses.find((c) => c.id === id)?.validMonths ?? 12;
  const renew = (t: AdminTraining) => {
    setBusy(`${t.user} ${t.course}`);
    onRenew(t).finally(() => setBusy(null));
  };
  return (
    <Card title="Training" aside={`Expiring means within ${data.expiringDays} days. Renew records the course as completed today.`} pad={false}>
      <Table
        bare
        head={["User", "Name", "Course", "Valid until", "Left", "State", "Needed for", ""]}
        rows={data.training.map((t) => [
          <Mono key="u">{t.user}</Mono>,
          <span key="n" className="whitespace-nowrap">
            {t.name ?? "–"}
          </span>,
          <span key="c" title={t.title ?? undefined}>
            <Mono>{t.course}</Mono>
            <span className="block text-xs text-muted">{t.title}</span>
          </span>,
          <span key="v" className="whitespace-nowrap">
            {t.validUntil}
          </span>,
          <span key="l" className={`whitespace-nowrap ${t.state === "valid" ? "text-muted" : t.state === "expired" ? "text-alert" : "text-warn"}`}>
            {left(t.daysLeft)}
          </span>,
          <TrainingChip key="s" state={t.state} />,
          <Cps key="cp" ids={t.checkpoints} />,
          canEdit ? (
            <span key="a" className="flex justify-end">
              <button
                onClick={() => renew(t)}
                disabled={busy === `${t.user} ${t.course}`}
                title={`Completed today, valid for ${months(t.course)} months`}
                className={`rounded-md border px-2 py-0.5 text-xs font-medium disabled:opacity-50 ${
                  t.state === "valid" ? "border-line text-muted hover:bg-surface" : "border-accent text-accent hover:bg-accent-soft"
                }`}
              >
                {busy === `${t.user} ${t.course}` ? "Renewing…" : "Renew"}
              </button>
            </span>
          ) : (
            <span key="a" />
          ),
        ])}
      />
    </Card>
  );
}

// ---------- Data ----------

function Data({ data, reload }: { data: AdminData; reload: () => void }) {
  const { request } = useSim();
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState<{ tone: Tone; text: string } | null>(null);
  const [del, setDel] = useState<AdminRun | null>(null);
  const admin = data.users.find((u) => u.role === ADMIN_ROLE && u.active);

  const exportRun = (id: number) => {
    setBusy(id);
    request<Record<string, unknown>>({ cmd: "export_run", id }, "export_run")
      .then((r) => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `site-run-${id}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNote(null);
      })
      .catch((e: Error) => setNote({ tone: "alert", text: e.message }))
      .finally(() => setBusy(null));
  };

  if (!data.db) return <Empty>No database. The simulation was started with --no-db, so no runs are stored.</Empty>;

  return (
    <div className="space-y-4">
      {note && (
        <p role="status" className={`rounded-lg px-4 py-2.5 text-sm ${note.tone === "alert" ? "bg-alert-soft text-alert" : "bg-ok-soft text-ok"}`}>
          {note.text}
        </p>
      )}
      <Card
        title="Runs"
        aside={
          <>
            <span title={data.db.path} className="font-mono">
              {data.db.path.split("/").slice(-2).join("/")}
            </span>
            <span>{fmtBytes(data.db.bytes)}</span>
            <button onClick={reload} className="rounded-md border border-line px-2 py-0.5 font-medium text-ink hover:bg-surface">
              Refresh
            </button>
          </>
        }
        pad={false}
      >
        <Table
          bare
          empty="No runs stored."
          head={["Run", "Started", "Outcome", "Mode", "Sim time", "Records", ""]}
          rows={data.runs.map((r) => [
            <Link key="id" href={`/history?run=${r.id}`} className="font-medium text-accent hover:underline">
              {r.id}
            </Link>,
            <span key="s" className="whitespace-nowrap">
              {fmtWhen(r.started_at)}
            </span>,
            r.recording ? (
              <Chip key="o" tone="accent">
                Recording
              </Chip>
            ) : (
              <Chip key="o" tone={OUTCOME[r.outcome ?? ""] ?? "neutral"}>
                {r.outcome ?? "–"}
              </Chip>
            ),
            r.mode,
            r.sim_s != null ? `${r.sim_s} s` : "–",
            fmtN(r.records),
            <span key="a" className="flex justify-end gap-1.5">
              <button
                onClick={() => exportRun(r.id)}
                disabled={busy === r.id}
                className="rounded-md border border-line px-2 py-0.5 text-xs font-medium hover:bg-surface disabled:opacity-50"
              >
                {busy === r.id ? "Exporting…" : "Export"}
              </button>
              <button
                onClick={() => setDel(r)}
                disabled={r.recording || !admin}
                title={r.recording ? "Recording now" : undefined}
                className="rounded-md border border-line px-2 py-0.5 text-xs font-medium text-alert hover:bg-alert-soft disabled:opacity-40"
              >
                Delete
              </button>
            </span>,
          ])}
        />
      </Card>
      {del && admin && (
        <DeleteDialog
          run={del}
          user={admin.id}
          userLabel={`${admin.name}, ${admin.roleName}`}
          onClose={() => setDel(null)}
          onDone={(rows) => {
            setDel(null);
            setNote({ tone: "ok", text: `Run ${del.id} deleted, ${fmtN(rows)} records. Logged in the admin log.` });
            reload();
          }}
        />
      )}
    </div>
  );
}

// ---------- Admin log ----------

function Log({ data, name }: { data: AdminData; name: (id?: string | null) => string }) {
  const text = (l: AdminData["log"][number]) =>
    l.action === "delete_run"
      ? `Run ${l.run_ref} deleted${l.detail?.rows != null ? `, ${fmtN(l.detail.rows)} records` : ""}`
      : changeText(l.action, name(l.detail?.user), l.detail ?? {});
  return (
    <Card title="Admin log" aside="Every change the super admin makes, kept when a run is deleted" pad={false}>
      {data.log.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted">No changes yet.</p>
      ) : (
        <Table
          bare
          head={["When", "Change", "By"]}
          rows={data.log.map((l) => [
            <span key="w" className="whitespace-nowrap">
              {fmtWhen(l.wall_time)}
            </span>,
            text(l),
            <span key="u" className="whitespace-nowrap">
              {name(l.user)}
            </span>,
          ])}
        />
      )}
    </Card>
  );
}

function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEscape(true, onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <button aria-label="Cancel" className="absolute inset-0 cursor-default bg-ink/20" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={label} className="anim-toast relative w-full max-w-sm rounded-xl border border-line bg-bg p-5 shadow-xl">
        {children}
      </div>
    </div>
  );
}

function DeactivateDialog({ user, onClose, onConfirm }: { user: AdminUser; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const alone = user.onlySigner;
  return (
    <Modal label={`Deactivate ${user.name}`} onClose={onClose}>
      <h2 className="text-base font-semibold">Deactivate {user.name}?</h2>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        {user.name}, {user.roleName.toLowerCase()}, can no longer sign anything. You can reactivate the account at any time. Both changes go into the admin log.
      </p>
      {alone.length > 0 && (
        <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-[13px] leading-relaxed text-warn">
          Nobody else may sign <Cps ids={alone} />. A run waits at {alone.length > 1 ? "those steps" : "that step"} until {user.name} is back.
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <button onClick={onClose} className="flex-1 rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-surface">
          Cancel
        </button>
        <button
          autoFocus
          onClick={() => {
            setBusy(true);
            onConfirm();
          }}
          disabled={busy}
          className="flex-1 rounded-lg bg-alert px-3 py-2 text-sm font-semibold text-white hover:bg-alert/90 disabled:opacity-40"
        >
          {busy ? "Deactivating…" : "Deactivate"}
        </button>
      </div>
    </Modal>
  );
}

function DeleteDialog({
  run,
  user,
  userLabel,
  onClose,
  onDone,
}: {
  run: AdminRun;
  user: string;
  userLabel: string;
  onClose: () => void;
  onDone: (rows: number) => void;
}) {
  const { request } = useSim();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEscape(true, onClose);
  const ok = typed.trim() === String(run.id);

  const go = () => {
    setBusy(true);
    request<{ rows: number }>({ cmd: "delete_run", id: run.id, confirm: run.id, user }, "delete_run")
      .then((r) => onDone(r.rows))
      .catch((e: Error) => {
        setErr(e.message);
        setBusy(false);
      });
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <button aria-label="Cancel" className="absolute inset-0 cursor-default bg-ink/20" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="del-title" className="anim-toast relative w-full max-w-sm rounded-xl border border-line bg-bg p-5 shadow-xl">
        <h2 id="del-title" className="text-base font-semibold">
          Delete run {run.id}?
        </h2>
        <dl className="mt-3 space-y-1 text-[13px]">
          {[
            ["Started", fmtWhen(run.started_at)],
            ["Outcome", run.outcome ?? "–"],
            ["Records", fmtN(run.records)],
            ["As", userLabel],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-muted">{k}</dt>
              <dd className="tnum font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <label className="mt-4 block text-xs text-muted">
          Type {run.id} to confirm
          <input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && ok && !busy && go()}
            inputMode="numeric"
            className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm text-ink"
          />
        </label>
        {err && <p className="mt-2 text-xs text-alert">{err}</p>}
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-surface">
            Cancel
          </button>
          <button
            onClick={go}
            disabled={!ok || busy}
            className="flex-1 rounded-lg bg-alert px-3 py-2 text-sm font-semibold text-white hover:bg-alert/90 disabled:opacity-40"
          >
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}
