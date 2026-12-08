// System diagram: ISA-95 levels, one shared event backbone, new parts outlined in accent,
// older systems dashed, and red markers 1 to 5 for connections that still miss a standard.

type BoxProps = { x: number; y: number; w?: number; h?: number; t: string; s: string; s2?: string; kind?: "new" | "legacy" };

function Box({ x, y, w = 150, h = 54, t, s, s2, kind }: BoxProps) {
  const cls = kind === "new" ? "bx-new" : kind === "legacy" ? "bx-leg" : "bx";
  return (
    <g>
      <rect className={cls} x={x} y={y} width={w} height={h} rx="8" />
      <text className="bt" x={x + w / 2} y={y + 22} textAnchor="middle">{t}</text>
      <text className="bs" x={x + w / 2} y={y + 40} textAnchor="middle">{s}</text>
      {s2 && <text className="bs" x={x + w / 2} y={y + 56} textAnchor="middle">{s2}</text>}
    </g>
  );
}

function Gap({ n, x, y }: { n: number; x: number; y: number }) {
  return (
    <g>
      <circle className="gb" cx={x} cy={y} r="10" />
      <text className="gbt" x={x} y={y + 4} textAnchor="middle">{n}</text>
    </g>
  );
}

const COLS = [14, 177, 340, 503, 666, 829];
const STUBS = (y1: number, y2: number, cols = COLS) => cols.map((x) => `M${x + 140} ${y1}V${y2}`).join("");
// L4 to L3 links sit at x = 37, 200 and 363, left of each column's backbone stub.

export function Architecture() {
  return (
    <figure>
      <div className="overflow-x-auto rounded-xl border border-line [scrollbar-width:thin]">
        <svg
          viewBox="0 0 1000 490"
          className="dg block h-auto w-full min-w-[900px]"
          role="img"
          aria-label="System diagram. Level 4: ERP talks to each area only through its level-3 system, in both directions: process order down to MES and production confirmation and consumption up; deliveries and lot status down to WMS (SAP EWM) and goods movements up; inspection lots down to LIMS with QM and the usage decision up. QMS and the people apps (custody app, flow board, batch timeline) connect to a shared event backbone. Level 3: WMS, MES and eBR, LIMS with lab orchestrator, fleet management, a thin site orchestrator and the custody record, each connected to the backbone through one adapter. Levels 0 to 2: the Kardex through its WCS under WMS, line equipment under MES over OPC UA, PackML and MTP, lab instruments under LIMS over SiLA 2 and LADS, robot fleets under fleet management over VDA 5050, and doors, lifts and airlocks over OPC UA. Red markers show five missing standards: the transport order interface to fleet management, the building device model, robot to machine handover, robot to instrument handover, and a GxP custody event profile."
        >
          <defs>
            <marker id="arch-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" className="ah" />
            </marker>
          </defs>

          <rect className="layer" x="0" y="0" width="1000" height="104" rx="6" />
          <rect className="layer" x="0" y="174" width="1000" height="134" rx="6" />
          <rect className="layer" x="0" y="316" width="1000" height="170" rx="6" />
          <text className="who" x="14" y="22">Level 4 · enterprise</text>
          <text className="who" x="666" y="22">People · one app, one board, one timeline</text>
          <text className="who" x="490" y="196">Level 3 · operations</text>
          <text className="who" x="14" y="342">Levels 0 to 2</text>

          <g>
            <rect className="bx" x="14" y="32" width="476" height="54" rx="8" />
            <text className="bt" x="252" y="54" textAnchor="middle">ERP, e.g. SAP S/4HANA</text>
            <text className="bs" x="252" y="73" textAnchor="middle">talks to each area only through that area&apos;s level-3 system, both ways</text>
          </g>
          <Box x={503} y={32} t="QMS" s="deviations, CAPA" />
          <Box x={666} y={32} w={100} t="Custody app" s="release, accept" kind="new" />
          <Box x={775} y={32} w={100} t="Flow board" s="tasks, exceptions" kind="new" />
          <Box x={884} y={32} w={100} t="Batch timeline" s="QA review" kind="new" />
          <path className="ar" d="M170 90V118M643 90V118M716 90V118M825 90V118M934 90V118" markerEnd="url(#arch-a)" markerStart="url(#arch-a)" />

          <rect className="bus" x="14" y="122" width="972" height="44" rx="8" />
          <text className="bust" x="410" y="149">
            <tspan className="bust-b">Shared event backbone</tspan>
            <tspan dx="10">custody, status, transport events · one adapter per system</tspan>
          </text>
          <Gap n={5} x={962} y={144} />

          {/* ISA-95 level 4 to level 3: ERP to MES, EWM and LIMS/QM directly, in both directions */}
          <path d="M37 90V210M200 90V210M363 90V210" stroke="var(--bg)" strokeWidth="7" fill="none" />
          <path className="ar" d="M37 90V210M200 90V210M363 90V210" markerEnd="url(#arch-a)" markerStart="url(#arch-a)" style={{ stroke: "var(--ink)" }} />
          <text className="alab" x="45" y="105">↓ deliveries</text>
          <text className="alab" x="45" y="184">↑ goods</text>
          <text className="alab" x="45" y="198">movements</text>
          <text className="alab" x="208" y="105">↓ process order</text>
          <text className="alab" x="208" y="184">↑ confirmation,</text>
          <text className="alab" x="208" y="198">consumption</text>
          <text className="alab" x="371" y="105">↓ inspection lot</text>
          <text className="alab" x="371" y="184">↑ usage decision</text>

          <path className="ar" d={STUBS(170, 210)} markerEnd="url(#arch-a)" markerStart="url(#arch-a)" />
          <Gap n={1} x={643} y={190} />
          <Box x={14} y={214} h={72} t="WMS (SAP EWM)" s="stock, FEFO, picks, 1a" s2="warehouse level 3" />
          <Box x={177} y={214} h={72} t="MES / eBR" s="orders, recipes, eBR, 1c" s2="manufacturing level 3" />
          <Box x={340} y={214} h={72} t="LIMS with QM" s="samples, tests, results" s2="QC level 3, lab orchestrator" />
          <Box x={503} y={214} h={72} t="Fleet management" s="one queue, priorities" s2="ABB and Stäubli robots" />
          <Box x={666} y={214} h={72} t="Site orchestrator" s="timers, lot holds," s2="exception routing" kind="new" />
          <Box x={829} y={214} h={72} t="Custody record" s="append-only events" s2="EPCIS 2.0, archived" kind="new" />

          <path className="ar" d={STUBS(290, 348, COLS.slice(0, 4))} markerEnd="url(#arch-a)" markerStart="url(#arch-a)" />
          <text className="alab" x="160" y="324">WCS, GS1 labels</text>
          <text className="alab" x="323" y="324">OPC UA, PackML, MTP</text>
          <text className="alab" x="486" y="324">SiLA 2, LADS</text>
          <text className="alab" x="637" y="324" textAnchor="end">VDA 5050</text>
          <path className="ar" d="M657 262H660V326H741V348" markerEnd="url(#arch-a)" />
          <Gap n={2} x={700} y={326} />
          <text className="alab" x="748" y="342">OPC UA, I/O</text>

          <Box x={14} y={352} h={64} t="Kardex VLM, labels" s="storage, scanners, seals" />
          <Box x={177} y={352} h={64} t="Line equipment" s="filling, packaging, PAT" />
          <Box x={340} y={352} h={64} t="Lab instruments" s="prep, HPLC, mobile arm" />
          <Box x={503} y={352} h={64} t="Robot fleets" s="YuMi MoMa, Sterimove" />
          <Box x={666} y={352} h={64} t="Building" s="doors, lifts, airlock MAL-2" />
          <Box x={829} y={352} h={64} t="Older systems" s="join through an adapter" kind="legacy" />

          <path className="gapl" d="M578 418V442H89V418M252 442V418M415 442V418" />
          <Gap n={3} x={170} y={442} />
          <Gap n={4} x={497} y={442} />
          <text className="gtx" x="415" y="472" textAnchor="middle">
            Missing: a standard handover from robot to machine or storage, and from robot to instrument
          </text>
        </svg>
      </div>
      <figcaption className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-5 rounded border-2 border-accent" />
          New and small
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-5 rounded border-2 border-dashed border-muted" />
          Older systems, through a translation adapter
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="font-semibold text-ink">↕</span>
          ISA-95 level 4 to level 3: ERP to MES, EWM and LIMS with QM, direct and both ways
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="grid size-4 place-items-center rounded-full bg-alert text-[10px] font-bold text-white">1</span>
          Connection still missing a standard (recommendations 1 to 5)
        </span>
      </figcaption>
      <p className="mt-2 text-sm text-muted">
        The ERP interfaces already validated, such as S/4HANA to EWM and EWM to the Kardex WCS, stay as they are.
      </p>
    </figure>
  );
}
