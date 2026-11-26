/**
 * Runs once when the Next.js server starts. Starts the background worker (Node.js runtime only),
 * which first requeues any runs that a previous process was working on when it stopped.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return; // never during `next build`
  const { getWorker } = await import("@/lib/worker");
  void getWorker().start();
}
