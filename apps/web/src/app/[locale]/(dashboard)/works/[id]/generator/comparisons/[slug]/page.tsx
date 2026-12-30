import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { workAPI } from '@/lib/api';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';
import { decodeAddressPart } from '@/lib/utils/address-part';
import { ComparisonDetailClient } from '@/components/works/detail/comparisons/ComparisonDetailClient';

export async function generateMetadata({
    params,
}: {
    params: Promise<{ id: string; slug: string }>;
}): Promise<Metadata> {
    const { id, slug } = await params;
    const t = await getTranslations('metadata.pages');

    try {
        const result = await workAPI.getComparison(id, decodeAddressPart(slug));
        return { title: result.comparison.title };
    } catch {
        return { title: t('comparisons') };
    }
}

type Params = { params: Promise<{ id: string; slug: string }> };

export default async function ComparisonDetailPage({ params }: Params) {
    const { id, slug } = await params;
    let result;

    try {
        result = await workAPI.getComparison(id, decodeAddressPart(slug));
    } catch (error) {
        notFoundOrThrow(error);
    }

    return (
        <ComparisonDetailClient
            workId={id}
            comparison={result.comparison}
            markdown={result.markdown}
            extendedAnalysisMarkdown={result.extendedAnalysisMarkdown}
        />
    );
}
