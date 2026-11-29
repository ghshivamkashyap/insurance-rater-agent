import { Calculator, FileSearch, ShieldCheck } from "lucide-react";
import { HistoryTable } from "@/components/history-table";
import { UploadPanel } from "@/components/upload-panel";

const STEPS = [
  {
    icon: FileSearch,
    title: "Read the policy",
    body: "AI extracts each fact with its page and a verbatim quote, then the quote is checked against the page text.",
  },
  {
    icon: Calculator,
    title: "Look up the grid",
    body: "Deterministic code maps RTO, fuel, CC and segment to the insurer's grid. Separate rates for OD and TP.",
  },
  {
    icon: ShieldCheck,
    title: "Cite or refuse",
    body: "Every rate comes with its exact cell. If the evidence doesn't support a rate, the app says why.",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-12">
      <section className="animate-fade-up space-y-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-medium tracking-wider text-brand uppercase">
            Brokerage lookup
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            Analyse a motor insurance policy
          </h1>
          <p className="text-pretty text-muted-foreground">
            Upload a policy PDF. The app finds the Own Damage and Third Party
            brokerage in the insurer&apos;s commission grid and shows the
            evidence for every step.
          </p>
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <UploadPanel />
          <ol className="grid content-start gap-3 sm:grid-cols-3 lg:grid-cols-1">
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                className="flex gap-3 rounded-xl border bg-card/60 p-4 shadow-xs"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                  <s.icon className="size-4" aria-hidden />
                </span>
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">
                    <span className="mr-1.5 font-mono text-xs text-muted-foreground">
                      0{i + 1}
                    </span>
                    {s.title}
                  </p>
                  <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                    {s.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <HistoryTable />
    </div>
  );
}
