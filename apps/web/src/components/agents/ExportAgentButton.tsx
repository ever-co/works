'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { exportAgentAction } from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import type { AgentExportEnvelope } from '@/lib/api/agents';
import { agentFileName } from '@/lib/agent-file';

function saveAsFile(fileName: string, envelope: AgentExportEnvelope): void {
    const text = JSON.stringify(envelope, null, 2);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
}

/** Saves the Agent as one file that **Import Agent** on the Agents page reads. */
export function ExportAgentButton({ agentId, slug }: { agentId: string; slug: string }) {
    const t = useTranslations('dashboard.agentsPage.transfer');
    const [isExporting, startExporting] = useTransition();

    const exportAgent = () => {
        startExporting(async () => {
            const result = await exportAgentAction(agentId).catch(() => null);
            if (result?.ok) {
                saveAsFile(agentFileName(slug), result.file);
                toast.success(t('exported'));
                return;
            }
            const looksSecret = result?.reason === 'looksSecret';
            toast.error(looksSecret ? t('exportLooksSecret') : t('exportFailed'));
        });
    };

    return (
        <Button
            variant="secondary"
            size="sm"
            onClick={exportAgent}
            loading={isExporting}
            className="gap-1.5 px-2.5 py-1 text-xs"
            data-testid="agent-settings-export"
        >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t('export')}
        </Button>
    );
}
