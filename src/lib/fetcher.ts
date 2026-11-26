/** SWR fetcher: JSON on success, throws the API's `error` message otherwise. */
export async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error(
      (body as { error?: string }).error ?? `Request failed (${res.status})`,
    );
  return body as T;
}
