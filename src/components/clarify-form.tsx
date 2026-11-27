"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
      ["yes", "Yes — included"],
      ["no", "No — not included"],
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
  treatLapseAsContinuous: { options: [["yes", "Yes — rate it as continuous"]] },
};

const field = "w-full rounded-md border bg-background px-2 py-1.5 text-sm";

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
    <Card className="border-amber-300 dark:border-amber-800">
      <CardHeader>
        <CardTitle>Answer and re-rate</CardTitle>
        <CardDescription>
          {questions.join(" ")} Your answers are recorded as reviewer-supplied
          facts and the policy is re-rated from the grid (the AI is not called
          again). The original run is kept.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {known.map((k) => {
              const def = INPUTS[k];
              return (
                <label key={k} className="space-y-1 text-sm">
                  <span className="font-medium">{ANSWER_LABELS[k]}</span>
                  {def.options ? (
                    <select
                      className={field}
                      value={values[k] ?? ""}
                      onChange={(e) =>
                        setValues({ ...values, [k]: e.target.value })
                      }
                    >
                      <option value="">— choose —</option>
                      {def.options.map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className={field}
                      type={def.type}
                      inputMode={def.type === "number" ? "decimal" : undefined}
                      value={values[k] ?? ""}
                      onChange={(e) =>
                        setValues({ ...values, [k]: e.target.value })
                      }
                    />
                  )}
                </label>
              );
            })}
          </div>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? "Re-rating…" : "Re-rate with these answers"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
