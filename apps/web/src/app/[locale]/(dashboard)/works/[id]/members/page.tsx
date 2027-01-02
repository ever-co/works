import { redirect } from 'next/navigation';
import { inCurrentWorkspace } from '@/lib/current-workspace';

type Params = { params: Promise<{ id: string }> };

export default async function LegacyMembersRedirect({ params }: Params) {
    const { id } = await params;
    redirect(await inCurrentWorkspace(`/works/${id}/settings/members`));
}
