'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ComposioTriggerType } from '@/lib/api/plugins-capabilities/composio-triggers';
import { ComposioTriggerFields } from './ComposioTriggerFields';
import type { TriggerDraft, TriggerFieldProblem } from './trigger-config';

interface ComposioEventSettingsProps {
    event: ComposioTriggerType;
    draft: TriggerDraft;
    problems: Record<string, TriggerFieldProblem>;
    onChange: (name: string, value: unknown) => void;
}

function OpenArrow({ isOpen }: { isOpen: boolean }) {
    if (isOpen) return <ChevronDown className="w-4 h-4" aria-hidden="true" />;
    return <ChevronRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />;
}

/** The required fields of an event are in view, the others one click away. */
export function ComposioEventSettings({
    event,
    draft,
    problems,
    onChange,
}: ComposioEventSettingsProps) {
    const t = useTranslations('dashboard.plugins.composio.triggers.dialog');
    const [isOpened, setIsOpened] = useState(false);
    const [seenProblems, setSeenProblems] = useState(problems);
    const required = event.fields.filter((field) => field.required);
    const optional = event.fields.filter((field) => !field.required);
    const hidesProblem = optional.some((field) => problems[field.name] !== undefined);

    // A problem opens the section once. Tied to the problem, it would close under the person who
    // starts to correct it.
    if (problems !== seenProblems) {
        setSeenProblems(problems);
        if (hidesProblem) setIsOpened(true);
    }

    return (
        <div className="space-y-4">
            {event.needsWebhookSetup && (
                <p className="text-sm text-warning">{t('needsWebhookSetup')}</p>
            )}
            {required.length > 0 && (
                <ComposioTriggerFields
                    fields={required}
                    draft={draft}
                    problems={problems}
                    onChange={onChange}
                />
            )}
            {optional.length > 0 && (
                <button
                    type="button"
                    aria-expanded={isOpened}
                    onClick={() => setIsOpened(!isOpened)}
                    className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-text-secondary dark:text-text-secondary-dark hover:text-text dark:hover:text-text-dark focus:outline-none focus:ring-2 focus:ring-primary/50"
                >
                    <OpenArrow isOpen={isOpened} />
                    {t('optionalSettings')}
                </button>
            )}
            {isOpened && (
                <ComposioTriggerFields
                    fields={optional}
                    draft={draft}
                    problems={problems}
                    onChange={onChange}
                />
            )}
        </div>
    );
}
