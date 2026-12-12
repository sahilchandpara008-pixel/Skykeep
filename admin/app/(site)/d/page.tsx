import { supabasePublic } from '@/lib/supabase/server';
import { isMetaAdQuery } from '@/lib/download-attribution';
import { APP_NAME, ADS_APK_URL, APK_URL } from '@/lib/site';
import { GetClient } from '../get/client';

export const metadata = { title: `Download ${APP_NAME} for Android` };
export const dynamic = 'force-dynamic';

/** Same rule as /get (and Puffle): only visitors from a Meta ad get the ads APK; everyone else the organic APK. */
export default async function Download({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) if (typeof v === 'string') q.set(k, v);
  const sb = supabasePublic();
  const [{ data: m }, { data: page }] = await Promise.all([
    sb.from('meta_settings').select('pixel_id, enabled').single(),
    // Text and Ads APK set in admin › Meta Pixel; ignored if the database does not have them yet.
    sb.from('meta_settings').select('page_title, page_subtitle, apk_url').maybeSingle(),
  ]);
  return (
    <main className="mx-auto max-w-xl px-4 py-10 text-center">
      <h1 className="text-3xl font-bold">{page?.page_title || `Get ${APP_NAME}`}</h1>
      <p className="mt-2 text-slate-300">{page?.page_subtitle || '15 GB free cloud storage and creator channels. Android 7.0 or newer.'}</p>
      {/* Ad visitors (this link, or remembered from /get in this browser session) get the ads APK; everyone else the normal APK. */}
      <GetClient ads={isMetaAdQuery(q)} adsApk={page?.apk_url || ADS_APK_URL} organicApk={APK_URL} pixelId={m?.enabled ? m.pixel_id : null} />
      <ol className="mx-auto mt-8 max-w-sm list-decimal space-y-1 text-left text-sm text-slate-300">
        <li>Tap Download and open the file when it finishes.</li>
        <li>If Android asks, allow installing from this browser.</li>
        <li>Open {APP_NAME} — no sign-up needed to start.</li>
      </ol>
    </main>
  );
}
