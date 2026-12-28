import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getWorkCapabilities } from '@ever-works/contracts';
import { workAPI } from '@/lib/api';
import { appBuildsWebAPI as appBuildsAPI } from '@/lib/api/app-builds';
import { ApiResponseError } from '@/lib/api/server-api';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';
import { canEdit } from '@/lib/permissions';
import type { AppBuildsListState } from '@/lib/works/app-builds.shared';
import { AppBuildsList } from '@/components/works/app/builds/AppBuildsList';
import { AppBuildPullTokenForm } from '@/components/works/app/builds/AppBuildPullTokenForm';
import {
    APP_BUILD_PULL_TOKEN_FORM_ID,
    AppBuildPullTokenNotice,
} from '@/components/works/app/builds/AppBuildPullTokenNotice';

/**
 * APW-05 T25 — the Builds tab: `/works/:id/builds` (plan §6.1).
 *
 * Offered only to a kind whose capability set has `builds` (today `app` alone,
 * Resolution R-7); every other kind answers `notFound()`, so a bookmark cannot
 * render a Builds list for a Work that can never have one.
 *
 * First paint is the server's read of `GET /api/works/:id/builds`. A `404` from
 * that route means the Builds controller is not deployed on this instance yet
 * (it ships in the aw-builds lane) and renders a calm empty state; any other
 * failure renders the spec's load-error line. Neither turns the page into an
 * error boundary.
 */
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.workDetail.builds');
    return { title: t('title') };
}

type Params = { params: Promise<{ id: string }> };

export default async function WorkBuildsPage({ params }: Params) {
    const { id } = await params;

    let work;
    try {
        work = (await workAPI.get(id)).work;
    } catch (error) {
        notFoundOrThrow(error);
    }

    if (!getWorkCapabilities(work.kind).builds) {
        notFound();
    }

    // APW-08 T49: whether changes are paused. Read beside the list and fail soft, as the Overview
    // does: the API still refuses a change while they are.
    const switchesRead = workAPI.getAppWorkSwitches().catch(() => null);

    let initialState: AppBuildsListState;
    try {
        initialState = { kind: 'ok', list: await appBuildsAPI.list(id) };
    } catch (error) {
        initialState =
            error instanceof ApiResponseError && error.statusCode === 404
                ? { kind: 'unavailable' }
                : { kind: 'error' };
    }

    const switches = await switchesRead;
    const editable = canEdit(work.userRole);
    const list = initialState.kind === 'ok' ? initialState.list : null;
    // The pull token only matters for a private image; an image known to be
    // public needs none (spec §6.5 "This image is already public").
    const showPullToken = Boolean(list && list.pullAccess?.visibility !== 'public');
    const now = Date.now();

    return (
        <div className="space-y-6">
            {/* FR-51: said at the top, the form is at the end of the page. */}
            {showPullToken && list && (
                <AppBuildPullTokenNotice
                    pullAccess={list.pullAccess}
                    now={now}
                    formHref={editable ? `#${APP_BUILD_PULL_TOKEN_FORM_ID}` : undefined}
                />
            )}
            <AppBuildsList
                workId={id}
                initialState={initialState}
                canEdit={editable}
                changesPaused={switches?.changesEnabled === false}
            />
            {showPullToken && list && (
                <AppBuildPullTokenForm
                    workId={id}
                    canEdit={editable}
                    pullAccess={list.pullAccess}
                    now={now}
                    imageRepository={list.imageRepository}
                />
            )}
        </div>
    );
}
