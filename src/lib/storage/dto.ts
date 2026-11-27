import type { PolicyDoc, RunDoc } from "@/lib/storage/repository";

/** JSON shapes returned by the API (string ids, ISO dates). */

export function toPolicyDTO(p: PolicyDoc) {
  return {
    id: p._id.toHexString(),
    filename: p.filename,
    sha256: p.sha256,
    sizeBytes: p.sizeBytes,
    pageCount: p.pageCount,
    uploadedAt: p.uploadedAt.toISOString(),
  };
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toRunDTO(r: RunDoc) {
  return {
    id: r._id.toHexString(),
    policyId: r.policyId.toHexString(),
    filename: r.filename,
    status: r.status,
    error: r.error,
    attempts: r.attempts,
    autoRetries: r.autoRetries ?? 0,
    retryAt: iso(r.retryAt),
    parentRunId: r.parentRunId ? r.parentRunId.toHexString() : null,
    answers: r.answers ?? null,
    result: r.result,
    meta: {
      ...r.meta,
      startedAt: iso(r.meta.startedAt),
      finishedAt: iso(r.meta.finishedAt),
    },
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export type RunDTO = ReturnType<typeof toRunDTO>;

const POLICY_TYPE_LABEL: Record<string, string> = {
  COMPREHENSIVE: "Comprehensive",
  SATP: "Stand-alone TP",
  SAOD: "Stand-alone OD",
};

/** Compact row for the history table. */
export function toRunSummary(r: RunDoc) {
  const res = r.result;
  const component = (c: "OD" | "TP") =>
    res
      ? {
          applicability: res.components[c].applicability,
          state: res.components[c].state,
          ratePercent: res.components[c].ratePercent,
        }
      : null;
  const insurer = res?.facts?.insurer;
  const policyType = res?.facts?.policyType?.value as string | undefined;
  return {
    id: r._id.toHexString(),
    policyId: r.policyId.toHexString(),
    filename: r.filename,
    status: r.status,
    error: r.error,
    retryAt: iso(r.retryAt),
    parentRunId: r.parentRunId ? r.parentRunId.toHexString() : null,
    insurer: insurer?.raw ?? (insurer?.value as string | undefined) ?? null,
    policyType: policyType
      ? (POLICY_TYPE_LABEL[policyType] ?? policyType)
      : null,
    overallState: res?.overallState ?? null,
    od: component("OD"),
    tp: component("TP"),
    createdAt: r.createdAt.toISOString(),
  };
}

export type RunSummaryDTO = ReturnType<typeof toRunSummary>;
