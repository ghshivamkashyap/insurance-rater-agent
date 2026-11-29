import { cn } from "@/lib/utils";

/** Confidence bands used across the app (see README "Confidence"). */
export function confidenceLevel(score: number): "high" | "medium" | "low" {
  return score >= 0.8 ? "high" : score >= 0.5 ? "medium" : "low";
}

const BAR: Record<"high" | "medium" | "low", string> = {
  high: "bg-success",
  medium: "bg-warning",
  low: "bg-danger",
};

/** Thin labelled bar showing a 0–1 confidence score. */
export function ConfidenceMeter({
  score,
  level = confidenceLevel(score),
  className,
  compact = false,
}: {
  score: number;
  level?: "high" | "medium" | "low";
  className?: string;
  compact?: boolean;
}) {
  const pct = Math.max(0, Math.min(1, score)) * 100;
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="text-muted-foreground">Confidence</span>
        <span className="font-medium">
          <span className="capitalize">{level}</span>
          {!compact && (
            <span className="ml-1.5 font-mono text-muted-foreground tabular-nums">
              {score.toFixed(2)}
            </span>
          )}
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label="Confidence"
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={score}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-700 ease-out",
            BAR[level],
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
