"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { fetchJson } from "@/lib/fetcher";
import { cn } from "@/lib/utils";

interface Health {
  maxUploadMb: number | null;
}

/** Uploads one PDF with XHR (for a progress bar), then opens the run page. */
export function UploadPanel() {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { data: health } = useSWR<Health>("/api/health", fetchJson, {
    revalidateOnFocus: false,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const maxMb = health?.maxUploadMb ?? 25;

  function upload(file: File) {
    setError(null);
    if (
      file.type &&
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Only PDF files are accepted.");
      return;
    }
    if (file.size > maxMb * 1024 * 1024) {
      setError(`The file is larger than ${maxMb} MB.`);
      return;
    }
    const form = new FormData();
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/policies");
    xhr.upload.onprogress = (e) =>
      e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => {
      setProgress(null);
      setError("Upload failed — check your connection and try again.");
    };
    xhr.onload = () => {
      setProgress(null);
      let body: { runId?: string; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON error page */
      }
      if (xhr.status === 202 && body.runId) {
        void mutate("/api/runs");
        router.push(`/runs/${body.runId}`);
      } else {
        setError(body.error ?? `Upload failed (HTTP ${xhr.status}).`);
      }
    };
    setProgress(0);
    xhr.send(form);
  }

  const busy = progress !== null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Analyse a policy</CardTitle>
        <CardDescription>
          Upload a motor insurance policy PDF (up to {maxMb} MB). The app
          extracts the policy facts and looks up the OD and TP brokerage rate in
          the insurer&apos;s grid, citing every step.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div
          role="button"
          tabIndex={0}
          aria-disabled={busy}
          onClick={() => !busy && inputRef.current?.click()}
          onKeyDown={(e) =>
            (e.key === "Enter" || e.key === " ") &&
            !busy &&
            inputRef.current?.click()
          }
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f && !busy) upload(f);
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors",
            dragging
              ? "border-primary bg-muted"
              : "border-border hover:bg-muted/50",
            busy && "cursor-wait opacity-70",
          )}
        >
          <p className="font-medium">
            Drop a PDF here or click to choose a file
          </p>
          <p className="text-sm text-muted-foreground">
            PDF only · max {maxMb} MB · scanned policies are fine
          </p>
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
        {busy && (
          <div className="space-y-1">
            <Progress value={progress} />
            <p className="text-sm text-muted-foreground">
              Uploading… {progress}%
            </p>
          </div>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          Choose PDF…
        </Button>
      </CardContent>
    </Card>
  );
}
