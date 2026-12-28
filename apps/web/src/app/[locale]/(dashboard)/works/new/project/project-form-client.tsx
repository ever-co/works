'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { ClipboardList, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/common/PageHeader';
import { useRouter } from '@/i18n/navigation';
import { createProjectWork } from '@/app/actions/dashboard/project-works';
import { ROUTES } from '@/lib/constants';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';
import {
    PROJECT_DESCRIPTION_MAX_LENGTH,
    PROJECT_NAME_MAX_LENGTH,
    type CreateProjectRefusal,
} from '@/lib/works/project-work.shared';

interface Problem {
    text: string;
    /** What the server said, when it said something. */
    reason?: string;
}

const LABEL_CLASS = 'text-xs font-medium text-text dark:text-text-dark';

/** Name and description, then straight to the new Project. What was typed stays until it exists. */
export default function ProjectFormClient() {
    const t = useTranslations('dashboard.workCreation.project');
    const router = useRouter();
    const answerOf = useAnswerOf();

    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [problem, setProblem] = useState<Problem | null>(null);
    // Stays on while the new Project opens, so a second press does not create a second one.
    const [isCreated, setIsCreated] = useState(false);
    const [isPending, startTransition] = useTransition();

    const isBusy = isPending || isCreated;
    const hasName = name.trim().length > 0;
    const canSubmit = hasName && !isBusy;

    const showRefusal = (result: CreateProjectRefusal) => {
        if (result.isDisabled) {
            setProblem({ text: t('unavailable') });
            return;
        }
        setProblem({ text: t('failed'), reason: result.error });
    };

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!canSubmit) return;

        setProblem(null);
        startTransition(async () => {
            const result = await answerOf(createProjectWork({ name, description }));
            if (isLostAnswer(result)) {
                // It asks to look first: "could not be created, try again" would make a second one.
                setProblem({ text: result.error });
                return;
            }
            if (!result.success) {
                showRefusal(result);
                return;
            }
            setIsCreated(true);
            toast.success(t('success', { name: result.project.name }));
            router.push(ROUTES.DASHBOARD_WORK(result.project.id));
        });
    };

    return (
        <div className="w-full space-y-6">
            <PageHeader
                icon={ClipboardList}
                title={t('title')}
                subtitle={t('subtitle')}
                tone="work"
            />

            <form
                onSubmit={handleSubmit}
                className={cn(
                    'rounded-lg border overflow-hidden',
                    'bg-card dark:bg-card-primary-dark/30',
                    'border-card-border dark:border-border-secondary-dark',
                )}
                data-testid="project-form"
            >
                <div className="px-5 py-4 space-y-4">
                    <div className="space-y-1.5">
                        <label htmlFor="project-name" className={LABEL_CLASS}>
                            {t('nameLabel')}
                        </label>
                        <Input
                            id="project-name"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            placeholder={t('namePlaceholder')}
                            maxLength={PROJECT_NAME_MAX_LENGTH}
                            disabled={isBusy}
                            required
                        />
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="project-description" className={LABEL_CLASS}>
                            {t('descriptionLabel')}
                        </label>
                        <Textarea
                            id="project-description"
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            placeholder={t('descriptionPlaceholder')}
                            maxLength={PROJECT_DESCRIPTION_MAX_LENGTH}
                            rows={4}
                            disabled={isBusy}
                        />
                    </div>

                    {problem && (
                        <div role="alert" className="space-y-1 text-xs text-danger">
                            <p>{problem.text}</p>
                            {problem.reason && <p dir="auto">{problem.reason}</p>}
                        </div>
                    )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-card-border dark:border-border-secondary-dark px-5 py-3.5">
                    <Button type="submit" disabled={!canSubmit} data-testid="project-submit">
                        {isBusy && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />}
                        {isBusy ? t('submitting') : t('submit')}
                    </Button>
                </div>
            </form>
        </div>
    );
}
