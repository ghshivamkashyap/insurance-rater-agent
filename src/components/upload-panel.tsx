"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useSWRConfig } from "swr";
import {
  CircleCheck,
  FileText,
  FileUp,
  LoaderCircle,
  TriangleAlert,
  X,
} from "lucide-react";
import { useHealth } from "@/components/health-indicator";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

type Phase = "idle" | "uploading" | "opening";

/** Uploads one PDF with XHR (for a progress bar), then opens the run page. */
export function UploadPanel() {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { data: health } = useHealth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const maxMb = health?.maxUploadMb ?? 25;
  const busy = phase !== "idle";

  function upload(f: File) {
    setError(null);
    if (
      f.type &&
      f.type !== "application/pdf" &&
      !f.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Only PDF files are accepted.");
      return;
    }
    if (f.size > maxMb * 1024 * 1024) {
      setError(`The file is larger than ${maxMb} MB.`);
      return;
    }
    setFile(f);
    const form = new FormData();
    form.append("file", f);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/policies");
    xhr.upload.onprogress = (e) =>
      e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => {
      setPhase("idle");
      setError("Upload failed. Check your connection and try again.");
    };
    xhr.onload = () => {
      let body: { runId?: string; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON error page */
      }
      if (xhr.status === 202 && body.runId) {
        setPhase("opening");
        void mutate("/api/runs?limit=100");
        router.push(`/runs/${body.runId}`);
      } else {
        setPhase("idle");
        setError(body.error ?? `Upload failed (HTTP ${xhr.status}).`);
      }
    };
    setProgress(0);
    setPhase("uploading");
    xhr.send(form);
  }

  function choose() {
    if (!busy) inputRef.current?.click();
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        role="button"
        tabIndex={busy ? -1 : 0}
        aria-disabled={busy}
        aria-label={`Upload a policy PDF, up to ${maxMb} MB`}
        onClick={choose}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            choose();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f && !busy) upload(f);
        }}
        className={cn(
          "group relative flex min-h-64 flex-1 cursor-pointer flex-col items-center justify-center gap-4 overflow-hidden rounded-2xl border border-dashed bg-card p-8 text-center shadow-card transition-all duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
          dragging
            ? "scale-[1.01] border-brand bg-brand-soft/60 ring-4 ring-brand/10"
            : "border-input hover:border-[color-mix(in_oklch,var(--input),var(--foreground)_20%)] hover:bg-subtle",
          busy && "cursor-default hover:bg-card",
        )}
      >
        {/* faint dotted texture */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)] opacity-50 [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:16px_16px]"
        />

        {!busy ? (
          <>
            <span
              className={cn(
                "relative grid size-12 place-items-center rounded-xl border bg-card text-muted-foreground shadow-xs transition-all duration-200 group-hover:-translate-y-0.5 group-hover:text-foreground",
                dragging && "-translate-y-1 border-brand/40 text-brand",
              )}
            >
              <FileUp className="size-5" aria-hidden />
            </span>
            <div className="relative space-y-1">
              <p className="font-medium">
                {dragging ? "Release to upload" : "Drop a policy PDF here"}
              </p>
              <p className="text-[0.8125rem] text-muted-foreground">
                or{" "}
                <span className="font-medium text-brand underline-offset-4 group-hover:underline">
                  browse your files
                </span>
              </p>
            </div>
            <div className="relative flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>PDF only</span>
              <span aria-hidden className="size-1 rounded-full bg-border" />
              <span>Up to {maxMb} MB</span>
              <span aria-hidden className="size-1 rounded-full bg-border" />
              <span>Scanned policies welcome</span>
            </div>
          </>
        ) : (
          <div className="relative w-full max-w-sm animate-fade-up space-y-4 text-left">
            <div className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-danger-soft text-danger">
                <FileText className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file?.name}</p>
                <p className="text-xs text-muted-foreground">
                  {file ? formatBytes(file.size) : ""}
                </p>
              </div>
              {phase === "opening" ? (
                <CircleCheck className="size-5 text-success" aria-hidden />
              ) : (
                <LoaderCircle
                  className="size-5 animate-spin text-muted-foreground"
                  aria-hidden
                />
              )}
            </div>
            <div className="space-y-1.5" aria-live="polite">
              <Progress value={phase === "opening" ? 100 : progress} />
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>
                  {phase === "opening"
                    ? "Uploaded. Opening the analysis…"
                    : progress < 100
                      ? "Uploading…"
                      : "Saving and queueing…"}
                </span>
                <span className="font-mono tabular-nums">
                  {phase === "opening" ? 100 : progress}%
                </span>
              </div>
            </div>
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) upload(f);
          }}
        />
      </div>

      {error && (
        <Alert variant="destructive" className="animate-fade-up">
          <TriangleAlert />
          <AlertTitle>Upload not accepted</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-2 right-2"
            aria-label="Dismiss"
            onClick={() => setError(null)}
          >
            <X />
          </Button>
        </Alert>
      )}
    </div>
  );
}
