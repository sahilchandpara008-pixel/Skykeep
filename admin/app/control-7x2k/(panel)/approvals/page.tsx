import { redirect } from 'next/navigation';

/** Manual approval of ads content is gone (organic users never get ads content, like Flixvault). Old links open Users. */
export default function Approvals() {
  redirect('/control-7x2k/users');
}
