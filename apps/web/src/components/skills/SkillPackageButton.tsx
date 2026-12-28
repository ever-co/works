'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { ROUTES } from '@/lib/constants';
import { SkillPackageForm } from './SkillPackageForm';
import { usePackableSkills } from './use-packable-skills';

function SkillPackageBody({ onClose }: { onClose: () => void }) {
    const t = useTranslations('dashboard.skillPackage');
    const { state, retry } = usePackableSkills();

    if (state.status === 'loading') {
        return (
            <p role="status" className="py-6 text-xs text-text-muted dark:text-text-muted-dark">
                {t('loading')}
            </p>
        );
    }
    if (state.status === 'failed') {
        return (
            <div className="py-4 space-y-3">
                <p role="alert" className="text-xs text-danger">
                    {t('loadFailed')}
                </p>
                <Button variant="secondary" size="sm" onClick={retry}>
                    {t('tryAgain')}
                </Button>
            </div>
        );
    }
    if (state.skills.length === 0) {
        return (
            <div className="py-4 space-y-3">
                <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('empty')}</p>
                <Button href={ROUTES.DASHBOARD_SKILL_NEW} size="sm">
                    {t('newSkill')}
                </Button>
            </div>
        );
    }
    return <SkillPackageForm skills={state.skills} onClose={onClose} />;
}

/** Opens the small dialog that packs chosen Skills into one zip. */
export function SkillPackageButton() {
    const t = useTranslations('dashboard.skillPackage');
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);

    return (
        <>
            <Button
                variant="secondary"
                size="sm"
                className="gap-1.5 shrink-0"
                onClick={() => setOpen(true)}
            >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                {t('button')}
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogClose onClose={close} />
                    <DialogHeader>
                        <DialogTitle className="text-base font-semibold text-text dark:text-text-dark pe-8">
                            {t('title')}
                        </DialogTitle>
                        <DialogDescription>{t('description')}</DialogDescription>
                    </DialogHeader>
                    <SkillPackageBody onClose={close} />
                </DialogContent>
            </Dialog>
        </>
    );
}
