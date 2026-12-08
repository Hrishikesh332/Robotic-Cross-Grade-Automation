import type { Metadata } from "next";
import { navNo } from "@/lib/nav";
import { PageHeader, Section } from "@/components/ui";
import { RECOMMENDATIONS, STANDARDS } from "@/lib/content";

export const metadata: Metadata = { title: "Standards" };

export default function StandardsPage() {
  return (
    <>
      <PageHeader eyebrow={`${navNo("/standards")} · Standards · Deliverable 7`} title="How the standards fit together, and eight asks to suppliers and industry groups.">
        Each standard solves one part of the problem. Together they cover most of the site, but five connections are
        still missing; they are the red numbers in the system diagram.
      </PageHeader>

      <section aria-label="Standards" className="pb-14">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Standard</th>
                <th className="py-2 pr-4 font-medium">Where we use it</th>
                <th className="py-2 font-medium">Value it adds</th>
              </tr>
            </thead>
            <tbody>
              {STANDARDS.map((s) => (
                <tr key={s.std} className="border-b border-line align-top">
                  <td className="py-3 pr-4 font-medium">{s.std}</td>
                  <td className="py-3 pr-4">{s.where}</td>
                  <td className="py-3 text-muted">{s.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Section title="Recommendations: what is still missing, and who should close it" intro="Red: a connection with no standard yet, marked with the same number in the system diagram and on the warehouse page.">
        <ol className="grid gap-4 md:grid-cols-2">
          {RECOMMENDATIONS.map((r) => {
            const gap = r.n <= 5;
            return (
              <li key={r.n} className={`rounded-xl border p-6 ${gap ? "border-alert/30" : "border-line"}`}>
                <div className="flex items-start gap-4">
                  <span
                    className={`grid size-9 shrink-0 place-items-center rounded-full font-mono text-sm font-bold ${
                      gap ? "bg-alert text-white" : "border-2 border-ink"
                    }`}
                  >
                    {r.n}
                  </span>
                  <div>
                    <h3 className="font-semibold">{r.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed">{r.body}</p>
                    <p className="mt-3 text-xs text-muted">Who: {r.who}</p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </Section>
    </>
  );
}
