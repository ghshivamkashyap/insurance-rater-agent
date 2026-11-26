import { Suspense } from "react";
import { RunView } from "@/components/run-view";

/**
 * The run id is runtime data (no generateStaticParams), so with Cache Components it must be read
 * inside <Suspense>. The page shell is static; RunView fetches the run from the API.
 */
export default function RunPage({ params }: PageProps<"/runs/[id]">) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
      {params.then(({ id }) => (
        <RunView id={id} />
      ))}
    </Suspense>
  );
}
