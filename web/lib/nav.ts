export type NavItem = { href: string; label: string; blurb: string; icon: string };

/** The app: live pages that read the running simulation. */
export const OPERATE: NavItem[] = [
  { href: "/", label: "Cockpit", blurb: "Run the order and take each action", icon: "cockpit" },
  { href: "/system", label: "System map", blurb: "Every system by ISA-95 level, live", icon: "map" },
  { href: "/erp", label: "ERP", blurb: "Order, documents, stock and quality", icon: "erp" },
  { href: "/mes", label: "MES", blurb: "Batch record, review by exception", icon: "mes" },
  { href: "/warehouse", label: "Warehouse", blurb: "EWM, Kardex, carts and transport", icon: "warehouse" },
  { href: "/qc", label: "QC", blurb: "LIMS, sample and HPLC run", icon: "qc" },
  { href: "/process", label: "Process", blurb: "Every step, its limits and record", icon: "process" },
  { href: "/materials", label: "Materials", blurb: "Material master, lots and stock", icon: "materials" },
  { href: "/maintenance", label: "Maintenance", blurb: "Plans, calibration and spare parts", icon: "maintenance" },
  { href: "/custody", label: "Custody", blurb: "Signatures and EPCIS events", icon: "custody" },
  { href: "/connections", label: "Connections", blurb: "Every connection by brief step", icon: "connections" },
  { href: "/history", label: "History", blurb: "Every recorded run, and a batch trace", icon: "history" },
  { href: "/admin", label: "Admin", blurb: "Users, signing rights, training and stored runs", icon: "admin" },
];

/** The sidebar: the everyday pages up top, everything else in groups that fold away. */
export type NavGroupDef = { id: string; title?: string; items: NavItem[] };
const byHref = (h: string) => OPERATE.find((n) => n.href === h)!;
export const SIDEBAR: NavGroupDef[] = [
  { id: "main", items: ["/", "/erp", "/mes", "/warehouse", "/qc"].map(byHref) },
  { id: "records", title: "Records", items: ["/materials", "/process", "/maintenance", "/custody", "/history"].map(byHref) },
  { id: "integration", title: "Integration", items: ["/system", "/connections"].map(byHref) },
];
/** Admin sits at the foot of the sidebar, beside the settings, not in a group of its own. */
export const ADMIN = byHref("/admin");

/** The story: static pages for the 10-minute talk, in pitch order. Pager and ← → follow this list. */
export const NAV: NavItem[] = [
  { href: "/brief", label: "Brief", blurb: "Five rules and the 10-minute talk", icon: "brief" },
  { href: "/flow", label: "Flow", blurb: "The brief's eight steps and the robot fleet", icon: "flow" },
  { href: "/handovers", label: "Handovers", blurb: "Four contracts between teams", icon: "handovers" },
  { href: "/exceptions", label: "Exceptions", blurb: "Two walked through, every other one owned", icon: "exceptions" },
  { href: "/gxp", label: "GxP", blurb: "Data integrity, validation, safety, access", icon: "gxp" },
  { href: "/pilot", label: "Pilot & roadmap", blurb: "Twelve weeks, then the site and beyond", icon: "pilot" },
  { href: "/people", label: "People", blurb: "Ownership, decisions and training", icon: "people" },
  { href: "/standards", label: "Standards", blurb: "How they fit, and eight recommendations", icon: "standards" },
  { href: "/value", label: "Value", blurb: "Success criteria, Q&A and evidence", icon: "value" },
];

/** Two-digit position of a story page, for page eyebrows. */
export function navNo(href: string) {
  return String(NAV.findIndex((n) => n.href === href) + 1).padStart(2, "0");
}

export function isStory(pathname: string) {
  return NAV.some((n) => n.href === pathname);
}

export function neighbours(pathname: string) {
  const i = NAV.findIndex((n) => n.href === pathname);
  return {
    index: i,
    prev: i > 0 ? NAV[i - 1] : undefined,
    next: i >= 0 && i < NAV.length - 1 ? NAV[i + 1] : undefined,
  };
}
