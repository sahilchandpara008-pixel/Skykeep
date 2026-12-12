import { requireAdmin, supabaseServer, supabaseSecret } from '@/lib/supabase/server';
import { run, str } from '@/lib/action';
import { Submit } from '@/components/ui';
import { Badge, btn, Card, Field, Input, PageHeader, Select, Table, Td, Th, formatDate } from '@/components/fv';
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

  const channelsOf = (uid: string) => (access ?? []).filter((x) => x.user_id === uid).map((x) => cname.get(x.channel_id) ?? '?');

  // Flixvault's Admins page: list on the left, add form on the right. SkyKeep invites by email (no temporary password).
  return (
    <>
      <PageHeader title="Admins" subtitle="People who can sign in to this panel." />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Table>
            <thead>
              <tr><Th>Email</Th><Th>Role</Th><Th>Channels</Th><Th>Added</Th><Th /></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {(admins ?? []).map((a) => (
                <tr key={a.user_id}>
                  <Td className="font-medium" main>{a.email ?? a.user_id.slice(0, 8)}</Td>
                  <Td side>{a.role === 'owner' ? <Badge tone="red">Owner</Badge> : <Badge>Content admin</Badge>}</Td>
                  <Td className="text-xs text-gray-600" label="Channels">
                    {a.role === 'owner' ? 'All' : channelsOf(a.user_id).length === 0 ? 'None' : channelsOf(a.user_id).join(', ')}
                  </Td>
                  <Td className="whitespace-nowrap" label="Added">{formatDate(a.created_at)}</Td>
                  <Td className="text-right" actions>
                    {a.user_id !== me.userId && (
                      <form action={remove}>
                        <input type="hidden" name="user_id" value={a.user_id} />
                        <Submit className="text-sm text-red-700 hover:underline" confirm={`Remove ${a.email ?? 'this admin'}? (The last owner cannot be removed.)`}>Remove</Submit>
                      </form>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>

        <Card>
          <h2 className="mb-1 font-semibold">Add an admin</h2>
          <p className="mb-4 text-sm text-gray-500">They get an email to set their password. Someone who already has an account is added straight away.</p>
          <form action={invite} className="space-y-3">
            <Field label="Email">
              <Input name="email" type="email" required />
            </Field>
            <Field label="Role">
              <Select name="role" defaultValue="content">
                <option value="content">Content admin (channels &amp; posts)</option>
                <option value="owner">Owner (full access)</option>
              </Select>
            </Field>
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-gray-700">Limit to channels</legend>
              <p className="mb-2 text-xs text-gray-500">Content admins only see the channels you tick here.</p>
              <div className="max-h-40 space-y-1 overflow-y-auto">
                {(channels ?? []).map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="channels" value={c.id} className="h-4 w-4" />
                    {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <Submit className={btn('primary', 'w-full')} confirm="Send this admin invite?">Add admin</Submit>
          </form>
        </Card>
      </div>
    </>
  );
}
