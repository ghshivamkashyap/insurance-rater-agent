"use client";

import useSWR from "swr";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { fetchJson } from "@/lib/fetcher";
import { cn } from "@/lib/utils";

export interface Health {
  ok: boolean;
  mongo: boolean;
  ocr: { tesseract: boolean; pdftoppm: boolean };
  llm: { configured: boolean; model: string | null };
  maxUploadMb: number | null;
  commit: string | null;
}

/** Shared SWR hook so the header and the upload panel make one /api/health request. */
export function useHealth() {
  return useSWR<Health>("/api/health", fetchJson, {
    revalidateOnFocus: false,
    refreshInterval: 60_000,
  });
}

function Row({
  label,
  ok,
  value,
}: {
  label: string;
  ok: boolean;
  value?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-6">
      <span className="opacity-70">{label}</span>
      <span className="flex items-center gap-1.5 font-medium">
        <span
          className={cn(
            "size-1.5 rounded-full",
            ok ? "bg-emerald-400" : "bg-amber-400",
          )}
        />
        {value ?? (ok ? "OK" : "Unavailable")}
      </span>
    </div>
  );
}

/** Live service status in the header: database, OCR tools and AI model configuration. */
export function HealthIndicator() {
  const { data, error, isLoading } = useHealth();
  const ocr = Boolean(data?.ocr.tesseract && data?.ocr.pdftoppm);
  const state = error
    ? "down"
    : !data
      ? "loading"
      : data.ok && data.llm.configured && ocr
        ? "ok"
        : data.ok
          ? "degraded"
          : "down";
  const label = {
    loading: "Connecting…",
    ok: "Operational",
    degraded: "Limited",
    down: "Offline",
  }[state];

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="inline-flex h-8 cursor-default items-center gap-2 rounded-full border bg-card px-3 text-xs font-medium text-muted-foreground shadow-xs transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
          />
        }
      >
        <span className="relative flex size-2">
          {state === "ok" && (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-40" />
          )}
          <span
            className={cn(
              "relative inline-flex size-2 rounded-full",
              state === "ok" && "bg-success",
              state === "degraded" && "bg-warning",
              state === "down" && "bg-danger",
              state === "loading" && "animate-pulse bg-muted-foreground/40",
            )}
          />
        </span>
        <span className="hidden sm:inline">{label}</span>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end" className="block min-w-56 p-3">
        {isLoading && <p>Checking services…</p>}
        {error && <p>Status unavailable: {error.message}</p>}
        {data && (
          <div className="space-y-1.5">
            <Row label="Database" ok={data.mongo} />
            <Row label="OCR (quote checks)" ok={ocr} />
            <Row
              label="AI extraction"
              ok={data.llm.configured}
              value={
                data.llm.configured
                  ? (data.llm.model ?? "configured")
                  : "Not configured"
              }
            />
            {data.commit && (
              <div className="flex items-center justify-between gap-6 border-t border-background/15 pt-1.5">
                <span className="opacity-70">Build</span>
                <span className="font-mono">{data.commit}</span>
              </div>
            )}
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
