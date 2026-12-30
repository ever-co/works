import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getWorkCapabilities } from '@ever-works/contracts';
import { loadSiteContent } from '@/app/actions/dashboard/site-content';
import { HomePageEditor } from '@/components/works/detail/home-page/HomePageEditor';
import { HomePageSkeleton } from '@/components/works/detail/home-page/HomePageSkeleton';
import { workAPI } from '@/lib/api';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.workDetail.homePage');
    return { title: t('title') };
}

type Params = { params: Promise<{ id: string }> };

async function StoredHomePage({ workId }: { workId: string }) {
    const initial = await loadSiteContent(workId);
    return <HomePageEditor workId={workId} initial={initial} />;
}

/** The home page copy lives in the Work's repository, so reading it can take a while. */
export default async function WorkHomePagePage({ params }: Params) {
    const { id } = await params;
    const answer = await workAPI.get(id).catch(notFoundOrThrow);
    if (!getWorkCapabilities(answer.work.kind).homePageCopy) {
        notFound();
    }

    const t = await getTranslations('dashboard.workDetail.homePage');
    return (
        <div className="space-y-6">
            <header>
                <h2 className="text-base font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h2>
                <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('subtitle')}
                </p>
            </header>
            <Suspense fallback={<HomePageSkeleton label={t('loading')} />}>
                <StoredHomePage workId={id} />
            </Suspense>
        </div>
    );
}
