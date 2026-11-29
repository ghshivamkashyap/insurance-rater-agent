"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  LoaderCircle,
  MessageCircleQuestion,
  TriangleAlert,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  ANSWER_LABELS,
  TATA_TYPES,
  type AnswerKey,
} from "@/lib/rating/answers";

/** Input definition per answer key: a fixed list of options, or a free number / text field. */
const INPUTS: Record<
  AnswerKey,
  { options?: [string, string][]; type?: "number" | "text" }
> = {
  fuel: {
    options: [
      ["PETROL", "Petrol"],
      ["DIESEL", "Diesel"],
      ["CNG", "CNG"],
      ["LPG", "LPG"],
      ["ELECTRIC", "Electric"],
      ["HYBRID", "Hybrid"],
    ],
  },
  cc: { type: "number" },
  odPremium: { type: "number" },
  ncbPercent: { type: "number" },
  paOwnerDriver: {
    options: [
      ["yes", "Yes, included"],
      ["no", "No, not included"],
    ],
  },
  rtoLocation: { type: "text" },
  manufactureYear: { type: "number" },
  policyType: {
    options: [
      ["COMPREHENSIVE", "Comprehensive / package"],
      ["SATP", "Stand-alone TP"],
      ["SAOD", "Stand-alone OD"],
    ],
  },
  vehicleClass: {
    options: [
      ["PRIVATE_CAR", "Private car"],
      ["TWO_WHEELER", "Two-wheeler"],
      ["COMMERCIAL", "Commercial vehicle"],
    ],
  },
  businessType: {
    options: [
      ["NEW", "New business"],
      ["RENEWAL", "Renewal (same insurer)"],
      ["ROLLOVER", "Rollover (different insurer)"],
    ],
  },
  tataType: { options: TATA_TYPES.map((t) => [t, t]) },
  treatLapseAsContinuous: { options: [["yes", "Yes, rate it as continuous"]] },
};

/** "Answer and re-rate": supplies the missing facts a result asks for and opens the re-rated run. */
export function ClarifyForm({
  runId,
  keys,
  questions,
}: {
  runId: string;
  keys: string[];
  questions: string[];
}) {
  const router = useRouter();
  const known = keys.filter((k): k is AnswerKey => k in INPUTS);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (known.length === 0) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const answers = Object.fromEntries(
      Object.entries(values).filter(([, v]) => v.trim() !== ""),
    );
    if (Object.keys(answers).length === 0) {
      setError("Fill in at least one answer.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/runs/${runId}/clarify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok && body.runId) router.push(`/runs/${body.runId}`);
    else
      setError(
        [body.error, ...(body.issues ?? [])].filter(Boolean).join(" ") ||
          `Re-rating failed (HTTP ${res.status}).`,
      );
  }

  return (
    <section className="overflow-hidden rounded-xl border border-warning-border bg-card shadow-card">
      <header className="flex gap-3 border-b border-warning-border bg-warning-soft px-5 py-4">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-card text-warning shadow-xs">
          <MessageCircleQuestion className="size-4" aria-hidden />
        </span>
        <div className="space-y-1">
          <h3 className="text-[0.9375rem] font-semibold tracking-tight">
            Answer and re-rate
          </h3>
          {questions.length > 0 && (
            <p className="text-[0.8125rem] text-pretty text-foreground/80">
              {questions.join(" ")}
            </p>
          )}
        </div>
      </header>
      <form onSubmit={submit} className="space-y-4 px-5 py-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {known.map((k) => {
            const def = INPUTS[k];
            const id = `answer-${k}`;
            const set = (v: string) => setValues({ ...values, [k]: v });
            return (
              <div key={k} className="space-y-1.5">
                <label htmlFor={id} className="text-[0.8125rem] font-medium">
                  {ANSWER_LABELS[k]}
                </label>
                {def.options ? (
                  <NativeSelect
                    id={id}
                    value={values[k] ?? ""}
                    disabled={busy}
                    onChange={(e) => set(e.target.value)}
                  >
                    <option value="">Choose…</option>
                    {def.options.map(([v, label]) => (
                      <option key={v} value={v}>
                        {label}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input
                    id={id}
                    type={def.type}
                    inputMode={def.type === "number" ? "decimal" : undefined}
                    value={values[k] ?? ""}
                    disabled={busy}
                    onChange={(e) => set(e.target.value)}
                  />
                )}
              </div>
            );
          })}
        </div>
        {error && (
          <Alert variant="destructive" className="animate-fade-up">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-pretty text-muted-foreground">
            Answers are saved as reviewer-supplied facts and the policy is
            re-rated from the grid. The AI is not called again and the original
            run is kept.
          </p>
          <Button type="submit" disabled={busy} className="shrink-0">
            {busy && <LoaderCircle className="animate-spin" aria-hidden />}
            {busy ? "Re-rating…" : "Re-rate with these answers"}
          </Button>
        </div>
      </form>
    </section>
  );
}
