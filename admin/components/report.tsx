/** Builds `${base}?…` from the current params plus a patch, dropping empty values. */
export function urlWith(base: string, sp: Record<string, string | undefined>, patch: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...sp, msg: undefined, err: undefined, n: undefined, ...patch })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}
