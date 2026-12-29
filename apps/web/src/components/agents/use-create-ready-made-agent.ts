'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
    createReadyMadeAgentAction,
    type CreateReadyMadeAgentResult,
} from '@/app/actions/agent-templates';
import { ROUTES } from '@/lib/constants';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';

export interface ReadyMadeAgentRefusal {
    slug: string;
    name: string;
    text: string;
    /** Where the person goes on, when trying again is not enough. */
    wayOut?: { href: string; label: 'seeYourAgents' | 'openLeft' };
}

function wayOutOf(answer: CreateReadyMadeAgentResult): ReadyMadeAgentRefusal['wayOut'] {
    if (answer.success) return undefined;
    if (answer.reason === 'nameTaken') {
        return { href: ROUTES.DASHBOARD_AGENTS, label: 'seeYourAgents' };
    }
    if (answer.reason === 'setupLeft') {
        return { href: ROUTES.DASHBOARD_AGENT_SETTINGS(answer.agentId), label: 'openLeft' };
    }
    return undefined;
}

/** Makes the person's own copy of a ready-made Agent, one at a time. */
export function useCreateReadyMadeAgent(onCreated: (agentId: string) => void) {
    const t = useTranslations('dashboard.agentsPage.readyMade');
    const answerOf = useAnswerOf();
    const [pickedSlug, setPickedSlug] = useState<string | null>(null);
    const [isCreating, startCreating] = useTransition();
    const [refusal, setRefusal] = useState<ReadyMadeAgentRefusal | null>(null);

    const create = ({ slug, name }: { slug: string; name: string }) => {
        setPickedSlug(slug);
        setRefusal(null);
        startCreating(async () => {
            const answer = await answerOf(createReadyMadeAgentAction(slug));
            if (isLostAnswer(answer)) {
                setRefusal({ slug, name, text: answer.error });
                return;
            }
            if (!answer.success) {
                const text = t(answer.reason, { name });
                setRefusal({ slug, name, text, wayOut: wayOutOf(answer) });
                return;
            }
            toast.success(t('created', { name }));
            // Busy until what follows is there: a second click would only be refused.
            startCreating(() => onCreated(answer.agentId));
        });
    };

    return { create, isCreating, creatingSlug: isCreating ? pickedSlug : null, refusal };
}
