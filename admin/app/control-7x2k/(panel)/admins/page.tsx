import { requireAdmin, supabaseServer, supabaseSecret } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { dateTime } from '@/lib/format';
import { Badge, Card, CardHeader, PageHeader, RowCard, RowField, SectionTitle, Table } from '@/components/admin';
import { SITE_URL } from '@/lib/site';

async function invite(f: FormData) {
  'use server';
  await requireAdmin(true);
  await run('/control-7x2k/admins', 'Invite sent', async () => {
    const email = str(f, 'email').toLowerCase();
    const role = str(f, 'role') === 'owner' ? 'owner' : 'content';
    const channels = f.getAll('channels').map(String);
    const sec = supabaseSecret(); // server only
    // existing user? otherwise send an invite email
    let uid: string | undefined;
    const { data: list } = await sec.auth.admin.listUsers({ perPage: 1000 });
    uid = list?.users.find((u) => u.email?.toLowerCase() === email)?.id;
    if (!uid) {
      const { data, error } = await sec.auth.admin.inviteUserByEmail(email, { redirectTo: `${SITE_URL}/control-7x2k/login` });
      if (error) return { error };
      uid = data.user.id;
    }
    const sb = await supabaseServer(); // owner session: RLS checks is_owner
    const r = await sb.from('admins').upsert({ user_id: uid, role, email });
    if (r.error) return r;
    await sb.from('admin_channel_access').delete().eq('user_id', uid);
    if (role === 'content' && channels.length) {
      const c = await sb.from('admin_channel_access').insert(channels.map((channel_id) => ({ user_id: uid, channel_id })));
      if (c.error) return c;
    }
  });
}

async function remove(f: FormData) {
  'use server';
  const me = await requireAdmin(true);
  await run('/control-7x2k/admins', 'Admin removed', async () => {
    if (str(f, 'user_id') === me.userId) return { error: { message: 'You cannot remove yourself' } };
    return (await supabaseServer()).from('admins').delete().eq('user_id', str(f, 'user_id'));
  });
}

export default async function Admins() {
  const me = await requireAdmin(true);
  const sb = await supabaseServer();
  const [{ data: admins = [] }, { data: access = [] }, { data: channels = [] }] = await Promise.all([
    sb.from('admins').select('*').order('created_at'),
    sb.from('admin_channel_access').select('user_id, channel_id'),
    sb.from('channels').select('id,name').order('name'),
  ]);
  const cname = new Map((channels ?? []).map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader title="Admins" subtitle="People who can sign in to this panel. Content admins only see the channels you give them." />
      <div className="grid items-start gap-6 xl:grid-cols-3">
        <section className="min-w-0 xl:col-span-2">
          <SectionTitle className="mb-3" description={`${(admins ?? []).length} ${(admins ?? []).length === 1 ? 'person' : 'people'} can sign in`}>Current admins</SectionTitle>
          <Table className="min-w-[560px]" cards={(admins ?? []).map((a) => (
            <RowCard key={a.user_id} title={<span className="break-all">{a.email ?? a.user_id.slice(0, 8)}{a.user_id === me.userId && <span className="ml-2 text-xs font-normal text-muted">(you)</span>}</span>}
              aside={a.role === 'owner' ? <Badge tone="accent">Owner</Badge> : <Badge>Content admin</Badge>}
              actions={a.user_id !== me.userId ? <form action={remove}><input type="hidden" name="user_id" value={a.user_id} />
                <Submit className="btn-danger w-full" confirm={`Remove ${a.email ?? 'this admin'}? (The last owner cannot be removed.)`}>Remove</Submit></form> : undefined}>
              <RowField label="Channels"><span className="text-xs">{a.role === 'owner' ? 'All' : (access ?? []).filter((x) => x.user_id === a.user_id).map((x) => cname.get(x.channel_id)).join(', ') || 'None'}</span></RowField>
              <RowField label="Added"><span className="text-xs">{dateTime(a.created_at)}</span></RowField>
            </RowCard>
          ))}>
            <thead><tr><th>Email</th><th>Role</th><th>Channels</th><th>Added</th><th /></tr></thead>
            <tbody>{(admins ?? []).map((a) => (
              <tr key={a.user_id}>
                <td className="font-medium text-ink">{a.email ?? a.user_id.slice(0, 8)}{a.user_id === me.userId && <span className="ml-2 text-xs font-normal text-muted">(you)</span>}</td>
                <td className="whitespace-nowrap">{a.role === 'owner' ? <Badge tone="accent">Owner</Badge> : <Badge>Content admin</Badge>}</td>
                <td className="text-xs text-muted">{a.role === 'owner' ? 'All' : (access ?? []).filter((x) => x.user_id === a.user_id).map((x) => cname.get(x.channel_id)).join(', ') || 'None'}</td>
                <td className="whitespace-nowrap text-xs text-muted">{dateTime(a.created_at)}</td>
                <td className="text-right">{a.user_id !== me.userId && (
                  <form action={remove}><input type="hidden" name="user_id" value={a.user_id} />
                    <Submit className="btn-danger" confirm={`Remove ${a.email ?? 'this admin'}? (The last owner cannot be removed.)`}>Remove</Submit></form>)}</td>
              </tr>))}</tbody>
          </Table>
        </section>
        <Card>
          <CardHeader title="Invite an admin" description="They get an email to set their password. Someone who already has an account is added straight away." />
          <form action={invite} className="space-y-3">
            <div><label className="label" htmlFor="em">Email</label><input id="em" name="email" type="email" className="input" required placeholder="name@example.com" /></div>
            <div><label className="label" htmlFor="role">Role</label><select id="role" name="role" className="input"><option value="content">Content admin (assigned channels only)</option><option value="owner">Owner (everything)</option></select>
              <p className="help">Owners see every page, including payments and users.</p></div>
            <fieldset><legend className="label">Channel access (content admins only)</legend>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-line p-2">{(channels ?? []).map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm max-md:min-h-10"><input type="checkbox" name="channels" value={c.id} /> {c.name}</label>))}
                {!channels?.length && <p className="text-xs text-muted">No channels yet.</p>}</div></fieldset>
            <div className="border-t border-line pt-4"><Submit className="btn-primary w-full" confirm="Send this admin invite?">Send invite</Submit></div>
          </form>
        </Card>
      </div>
    </>
  );
}
