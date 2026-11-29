import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth/require-user';
import { getProjectHubData } from '@/lib/project-hub/queries';
import { hubTabs, type HubTab } from '@/lib/project-hub/types';
import { ProjectHub } from '@/components/project-hub/project-hub';

export const metadata = { title: 'Detail Proyek' };
export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [user, { id }, query] = await Promise.all([
    requireUser(),
    params,
    searchParams,
  ]);
  const data = await getProjectHubData(user, id);
  if (!data) notFound();
  const candidate =
    typeof query.tab === 'string' && hubTabs.includes(query.tab as HubTab)
      ? (query.tab as HubTab)
      : 'overview';
  const allowed =
    candidate === 'overview' ||
    (candidate === 'planning' &&
      (data.permissions.timePlan ||
        data.permissions.boq ||
        data.permissions.materials ||
        data.permissions.teamTargets ||
        data.permissions.finance)) ||
    (['fabrication', 'fat', 'delivery', 'site-work'].includes(candidate) &&
      data.permissions.operations) ||
    (candidate === 'documents' && data.permissions.documents) ||
    (candidate === 'history' && data.history.length > 0);
  return (
    <ProjectHub
      key={`${id}-${candidate}`}
      data={data}
      tab={allowed ? candidate : 'overview'}
    />
  );
}
