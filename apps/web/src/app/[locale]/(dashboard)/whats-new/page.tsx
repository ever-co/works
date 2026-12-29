import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { buildGitHubLinks } from '@/lib/about-info';
import { readWhatsNewView } from '@/components/whats-new/whats-new-address';
import { WhatsNewClient } from './whats-new-client';
import { readFirstPage } from './whats-new-read';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('metadata.pages');
    return { title: t('whatsNew') };
}

type WhatsNewSearchParams = Promise<{
    category?: string | string[];
    entry?: string | string[];
}>;

function firstParam(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

/**
 * What's new (AW-14) — `/whats-new`: every product update of this version,
 * newest first. `?category=` opens a filtered list and `?entry=<slug>` is the
 * link to one update. An update this version does not have gets its own
 * message, and a failed read reaches the client as "could not load".
 */
export default async function WhatsNewPage({
    searchParams,
}: {
    searchParams: WhatsNewSearchParams;
}) {
    const params = await searchParams;
    const view = readWhatsNewView(firstParam(params.category), firstParam(params.entry));
    const { page, missingEntry } = await readFirstPage(view);
    const { releases } = buildGitHubLinks(process.env.NEXT_PUBLIC_GITHUB_REPO_URL);

    return (
        <WhatsNewClient
            key={view.entry ?? ''}
            initialPage={page}
            missingEntry={missingEntry}
            releaseNotesUrl={releases}
        />
    );
}
