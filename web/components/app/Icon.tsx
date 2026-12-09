// Small 16 px line icons for the sidebar and buttons. Drawn here, no icon font.

const PATHS: Record<string, string> = {
  cockpit: "M3 13a5 5 0 0 1 10 0M8 13l2.5-3.5M2 13h12",
  map: "M3 3h4v3H3zM9 3h4v3H9zM6 10h4v3H6zM5 6v2h6V6M8 8v2",
  erp: "M3 2.5h10v11H3zM5.5 5.5h5M5.5 8h5M5.5 10.5h3",
  mes: "M2 13V7l3 2V7l3 2V7l3 2V4h3v9z",
  warehouse: "M2 6l6-3.5L14 6v7.5H2zM5 13.5v-4h6v4M5 11.5h6",
  qc: "M6 2.5h4M6.5 2.5v4L3 12.5a.8.8 0 0 0 .7 1h8.6a.8.8 0 0 0 .7-1L9.5 6.5v-4M5 10h6",
  custody: "M8 2l5 2v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4zM5.8 8l1.6 1.6L10.5 6.5",
  connections: "M4 4.5a1.5 1.5 0 1 0 0-.01M12 4.5a1.5 1.5 0 1 0 0-.01M8 11.5a1.5 1.5 0 1 0 0-.01M5.4 4.5h5.2M4.8 5.8l2.4 4.4M11.2 5.8l-2.4 4.4",
  brief: "M4 2.5h6l2 2v9H4zM6 7h4M6 9.5h4",
  flow: "M2 8h3l1.5-3 3 6L11 8h3",
  handovers: "M2 9l3-3 3 2 3-3 3 3M2 12h12",
  exceptions: "M8 2.5l6 11H2zM8 6.5v3.5M8 11.8v.2",
  gxp: "M4 2.5h8v11H4zM6 5.5h4M6 8h4M6 10.5h2",
  pilot: "M3 13l3-3M6.5 9.5l5-5c.8-.8 1.5-1 2-1-.1.6-.3 1.3-1 2l-5 5zM5 7l-2 .5L5 5.5h2M9 11l-.5 2 1.5-2V9",
  people: "M6 7a2 2 0 1 0 0-.01M2.5 13c.4-2 1.8-3 3.5-3s3.1 1 3.5 3M11 6.5a1.6 1.6 0 1 0 0-.01M10.5 9.6c1.6 0 2.7.9 3 2.4",
  standards: "M8 2.5l1.7 3.4 3.8.6-2.7 2.6.6 3.8L8 11.1l-3.4 1.8.6-3.8-2.7-2.6 3.8-.6z",
  value: "M2.5 13.5h11M4 11V8M7 11V5M10 11V7M13 11V3.5",
  process: "M3 3.5h4v3H3zM9 9.5h4v3H9zM5 6.5v4.5h4M11 6.5V9.5M7 5h4v1.5",
  materials: "M2.5 5l5.5-2.5L13.5 5v6L8 13.5 2.5 11zM2.5 5L8 7.5 13.5 5M8 7.5v6",
  maintenance: "M10 2.5a3 3 0 0 0-2.8 4L2.8 10.9a1.2 1.2 0 0 0 1.7 1.7l4.4-4.4A3 3 0 0 0 13 5.5l-1.8 1.8-1.7-.4-.4-1.7z",
  history: "M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.8v2.6h2.6M8 5v3.2l2.2 1.4",
  menu: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11",
  close: "M4 4l8 8M12 4l-8 8",
  copy: "M5.5 5.5h7v7h-7zM3.5 10.5v-7h7",
  check: "M3.5 8.5l3 3 6-7",
  play: "M5 3.5v9l7-4.5z",
  reset: "M3 8a5 5 0 1 0 1.5-3.5M3 2.5v2.5h2.5",
  bolt: "M9 2L4 9h3.5L7 14l5-7H8.5z",
  arrow: "M3 8h10M9.5 4.5L13 8l-3.5 3.5",
  expand: "M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3",
  dot: "M8 7a1 1 0 1 0 0 .01",
  chevron: "M4.5 6.5L8 10l3.5-3.5",
  sliders: "M3 5h6M11 5h2M3 11h2M7 11h6M9 3.5v3M5 9.5v3",
  admin: "M6 6.5a2 2 0 1 0 0-.01M2.5 13c.4-2 1.8-3 3.5-3 1 0 1.9.3 2.5 1M11.5 9v1M11.5 13v1M9.3 10.3l.8.6M12.9 12.1l.8.6M9.3 12.7l.8-.6M12.9 10.9l.8-.6M11.5 10.6a1 1 0 1 0 0 1.8 1 1 0 1 0 0-1.8",
  // roles: who (or which machine) acts at a step, shown in the avatar instead of initials
  "role-planner": "M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3M5 9h2M9 9h2M5 11.5h2",
  "role-warehouse": "M3 7h4.5v4.5H3zM8.5 7H13v4.5H8.5zM5.75 2.5h4.5V7h-4.5zM2 13.5h12M3 11.5v2M8 11.5v2M13 11.5v2",
  "role-line": "M6 2h4v2H6zM6.5 4v1.2L5 7v6.5h6V7L9.5 5.2V4M5 10h6",
  "role-qc": "M2 13.5h12M2.5 9h11M5 2.5V11a1 1 0 0 0 2 0V2.5M9 2.5V11a1 1 0 0 0 2 0V2.5M4.3 2.5h3.4M8.3 2.5h3.4",
  "role-reviewer": "M5.5 3H4v10.5h8V3h-1.5M5.5 2h5v2h-5zM6 9l1.5 1.5 3-3.5",
  "role-supervisor": "M9.5 2.5H4v11h3.5M9.5 2.5L12 5v3M9.5 2.5V5H12M6 7h3M6 9.5h1.5M9 13.5l.4-1.6 3.6-3.6 1.2 1.2-3.6 3.6z",
  "role-flow": "M2 3h12v8H2zM5.5 13.5h5M8 11v2.5M4.5 8.5l2-2.5 2 1.5 3-3",
  "role-airlock": "M2.5 13.5v-10h11v10M8 3.5v10M6.5 8v1M9.5 8v1M1.5 13.5h13",
  "role-observer": "M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 1 0 0-3.6",
};

export function Icon({ name, className = "size-4" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={PATHS[name] ?? PATHS.dot} />
    </svg>
  );
}
