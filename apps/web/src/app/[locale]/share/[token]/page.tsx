import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PublishedView } from '@/components/share/PublishedView';
import { openSharedView } from '@/lib/api/public-shared-view';
import { NOT_FOR_SEARCH, notActiveMetadata } from './not-active-metadata';

type Params = { params: Promise<{ token: string }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Params): Promise<Metadata> {
    const { token } = await params;
    const opened = await openSharedView(token);
    if (opened.kind === 'notActive') return notActiveMetadata();

    const t = await getTranslations('share');
    const metadata: Metadata = {
        title: t('readOnly'),
        description: t('description'),
        referrer: 'no-referrer',
        robots: NOT_FOR_SEARCH,
    };
    if (opened.kind !== 'ok') return metadata;

    const { session, board } = opened.value;
    if (session.searchIndexable) delete metadata.robots;
    if (board.kind === 'ok') metadata.title = board.value.workspaceName;
    return metadata;
}

/**
 * `/share/[token]`: the read-only view a workspace owner published. It is in `PUBLIC_ROUTES` and
 * reads no session. The first board is in the HTML, so the page reads without JavaScript; the
 * token is traded for a view session in a request body and is in no address but this one.
 */
export default async function SharedViewPage({ params }: Params) {
    const { token } = await params;
    const opened = await openSharedView(token);

    if (opened.kind === 'notActive') notFound();
    if (opened.kind !== 'ok') {
        return (
            <PublishedView token={token} viewSession={null} board={null} problem={opened.kind} />
        );
    }

    const { session, board } = opened.value;
    const { viewSession } = session;
    if (board.kind !== 'ok') {
        return (
            <PublishedView
                token={token}
                viewSession={viewSession}
                board={null}
                problem={board.kind}
            />
        );
    }
    return (
        <PublishedView token={token} viewSession={viewSession} board={board.value} problem={null} />
    );
}
