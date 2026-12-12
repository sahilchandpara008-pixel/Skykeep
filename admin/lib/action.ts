import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

type Result = { error?: { message: string } | null; okMessage?: string } | void;

/**
 * Runs a mutation, then redirects back with a flash message. `fn` may return `okMessage` to say what really
 * happened ("3 sent, 1 failed") instead of the fixed success text.
 */
export async function run(path: string, ok: string, fn: () => Promise<Result>) {
  let err: string | null = null;
  try {
    const r = await fn();
    if (r && r.error) err = r.error.message;
    else if (r && typeof r.okMessage === 'string' && r.okMessage) ok = r.okMessage;
  } catch (e) {
    err = e instanceof Error ? e.message : 'Something went wrong';
  }
  revalidatePath(path.split('?')[0]);
  const sep = path.includes('?') ? '&' : '?';
  // `n` is different for every save, so the toast shows again when the same message arrives twice in a row.
  redirect(`${path}${sep}${err ? 'err' : 'msg'}=${encodeURIComponent(err ?? ok)}&n=${Date.now().toString(36)}`);
}

export const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
export const num = (f: FormData, k: string) => Number(f.get(k) ?? 0);
export const bool = (f: FormData, k: string) => f.get(k) === 'on' || f.get(k) === 'true';
