import { redirect } from 'next/navigation';

/** Approvals now live on the Users page (like Flixvault). Old links keep working. */
export default async function Approvals({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab;
  redirect(`/control-7x2k/users${tab && tab !== 'pending' ? `?access=${tab}` : ''}#access`);
}
