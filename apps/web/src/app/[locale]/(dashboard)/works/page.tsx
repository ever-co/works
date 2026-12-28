import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { getWorks, getWorkStats } from '@/app/actions/dashboard/works';
import WorksClient from './works-client';
import { ALL_WORK_KIND_CHIP_VALUES } from '@/lib/work-kinds/chip-values';
import { getDisabledWorkKinds } from '@/lib/feature-flags/work-kinds';
import { getAuthFromRequest } from '@/lib/auth';
import { ListFilterNotice } from '@/components/common/ListFilterNotice';
import { isUuid } from '@/lib/api/app-runtime-bff';
import { teamsAPI } from '@/lib/api/teams';
import { ROUTES } from '@/lib/constants';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('metadata.pages');
    return { title: t('works') };
}

type SearchParams = { searchParams: Promise<{ organizationId?: string | string[] }> };

/** Says whose Works these are. An Organization the person is not in has no name to show. */
async function OrganizationNotice({ organizationId }: { organizationId: string }) {
    const t = await getTranslations('dashboard.works.ofOrganization');
    const organizations = await teamsAPI.listOrganizations();
    const name = organizations.find((candidate) => candidate.id === organizationId)?.displayName;
    let text = t('noticeUnnamed');
    if (name) {
        text = t('notice', { organization: name });
    }
    return (
        <ListFilterNotice
            text={text}
            clearHref={ROUTES.DASHBOARD_WORKS}
            clearLabel={t('showAll')}
        />
    );
}

export default async function WorksPage({ searchParams }: SearchParams) {
    // `?organizationId=` shows the Works of one Organization, as the tile of a company Work counts them.
    const asked = (await searchParams).organizationId;
    let organizationId: string | undefined;
    if (isUuid(asked)) {
        organizationId = asked;
    }

    // Fetch all works with pagination
    const [response, statsResponse] = await Promise.all([
        getWorks({ limit: 20, offset: 0, organizationId }).catch(() => ({
            success: false,
            works: [],
            total: 0,
        })),
        getWorkStats().catch(() => ({
            success: false,
            totalWorks: 0,
            totalItems: 0,
            activeWebsites: 0,
            generatingCount: 0,
        })),
    ]);

    // APW-01 T23 — the quick-add composer's kind chips follow the same flag
    // set as `/works/new`, so the fail-closed App chip is absent here too while
    // `works-app` / `EVER_WORKS_APP_WORKS_ENABLED` is off. Never throws.
    const auth = await getAuthFromRequest().catch(() => null);
    const disabledKinds = Array.from(
        await getDisabledWorkKinds(ALL_WORK_KIND_CHIP_VALUES, auth?.user?.sub),
    );

    return (
        <>
            {organizationId && <OrganizationNotice organizationId={organizationId} />}
            <WorksClient
                key={organizationId ?? 'all'}
                organizationId={organizationId}
                disabledKinds={disabledKinds}
                initialWorks={response.works}
                totalWorks={response.total}
                initialStats={{
                    totalWorks: statsResponse.totalWorks,
                    totalItems: statsResponse.totalItems,
                    generatingCount: statsResponse.generatingCount,
                }}
            />
        </>
    );
}
