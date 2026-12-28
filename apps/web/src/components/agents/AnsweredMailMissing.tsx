import { useTranslations } from 'next-intl';
import { TextArrow } from '@/components/ui/text-arrow';

/** In place of the composer, so that an answer never goes out as a new conversation by accident. */
export function AnsweredMailMissing({ agentId }: { agentId: string }) {
    const t = useTranslations('dashboard.agentsPage.agentInbox');
    return (
        <div className="space-y-4">
            <h1 className="text-2xl font-semibold">{t('reply.title')}</h1>
            <p role="alert" className="text-sm">
                {t('reply.missing')}
            </p>
            <div className="flex flex-wrap gap-4 text-sm">
                <a href={`/agents/${agentId}/inbox`} className="underline">
                    <TextArrow to="back" /> {t('back')}
                </a>
                <a href={`/agents/${agentId}/inbox/compose`} className="underline">
                    {t('reply.writeNew')}
                </a>
            </div>
        </div>
    );
}
