'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import {
    Dialog,
    DialogPanel,
    DialogTitle,
    Disclosure,
    DisclosureButton,
    DisclosurePanel,
    Transition,
    TransitionChild,
} from '@headlessui/react';
import { cn } from '@/lib/utils/cn';
import { useTranslations } from 'next-intl';
import { HelpCenterPanel } from '@/components/help/HelpCenterPanel';
import {
    X,
    ExternalLink,
    BookOpen,
    Keyboard,
    Github,
    Bug,
    MessageCircle,
    LifeBuoy,
    ChevronDown,
    ListChecks,
    Server,
    Lightbulb,
    type LucideIcon,
} from 'lucide-react';

interface HelpDrawerProps {
    open: boolean;
    onClose: () => void;
    onboarding?: {
        currentStep: number;
        totalSteps: number;
        onOpen: () => void;
    };
    /** Shows the "Get set up" card on Home again (AW-20). Omitted: no entry for it. */
    onShowChecklist?: () => void;
    /**
     * Tab to show each time the drawer opens. Omitted keeps the drawer on the
     * tab the operator last chose (the Manual on first open).
     */
    initialTab?: HelpDrawerTab;
    /**
     * Help centre (AW-25) — an article of the manual to open at,
     * `<article>` or `<article>#<heading>`. When set, the drawer opens on the
     * Manual tab at that article; it wins over `initialTab`.
     */
    initialTarget?: string | null;
    /**
     * Counts the articles asked for from the command palette, which opens over an open drawer: a
     * new number shows `initialTarget` in place of what the manual showed.
     */
    articleRequest?: number;
}

export type HelpDrawerTab = 'manual' | 'tips' | 'shortcuts' | 'faq' | 'resources';

const DOCS_URL = 'https://docs.ever.works/docs';
const GITHUB_URL = 'https://github.com/ever-co/works';
const ISSUES_URL = 'https://github.com/ever-co/works/issues';
const DISCUSSIONS_URL = 'https://github.com/ever-co/works/discussions';

const APP_ENV = process.env.NEXT_PUBLIC_APP_ENV || process.env.NODE_ENV || 'production';
const STATUS_URL = process.env.NEXT_PUBLIC_STATUS_URL;

// Shared visual tokens so every block reads with the same rhythm.
const CARD = 'overflow-hidden rounded-xl border border-border dark:border-border-dark';
const DIVIDE = 'divide-y divide-border dark:divide-border-dark';
const ROW = 'flex items-center justify-between gap-3 px-4 py-2.5';

function SectionHeading({
    icon: Icon,
    children,
    trailing,
}: {
    icon?: LucideIcon;
    children: ReactNode;
    trailing?: ReactNode;
}) {
    return (
        <h3
            className={cn(
                'mb-3 flex items-center gap-2',
                'text-[11px] font-semibold uppercase tracking-wider',
                'text-text-secondary dark:text-text-secondary-dark',
            )}
        >
            {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{children}</span>
            {trailing && <span className="ms-auto">{trailing}</span>}
        </h3>
    );
}

/**
 * "Open onboarding (x/N)" — reopens the guided setup. Shown on the Tips tab
 * and at the top of the Manual's browse view, so it is one keystroke away
 * whichever tab the drawer opens on.
 */
function OnboardingEntry({
    onboarding,
    onClose,
}: {
    onboarding: NonNullable<HelpDrawerProps['onboarding']>;
    onClose: () => void;
}) {
    const t = useTranslations('dashboard.header.help');
    return (
        <section>
            <SectionHeading>{t('onboarding.title')}</SectionHeading>
            <button
                type="button"
                onClick={() => {
                    onboarding.onOpen();
                    onClose();
                }}
                className={cn(
                    CARD,
                    'w-full p-4 text-start transition-colors',
                    'bg-surface dark:bg-surface-secondary-dark',
                    'hover:border-primary/50',
                )}
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                        <p className="text-xs font-medium text-text dark:text-text-dark">
                            {t('onboarding.action', {
                                currentStep: onboarding.currentStep,
                                totalSteps: onboarding.totalSteps,
                            })}
                        </p>
                        <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                            {t('onboarding.description')}
                        </p>
                    </div>
                    <BookOpen className="h-5 w-5 flex-shrink-0 text-text-secondary dark:text-text-secondary-dark" />
                </div>
            </button>
        </section>
    );
}

/**
 * "Set up Ever Works": brings the first-hour checklist back to Home, also
 * after it was hidden. Sits right under the guided setup's entry.
 */
function ChecklistEntry({ onShow, onClose }: { onShow: () => void; onClose: () => void }) {
    const t = useTranslations('dashboard.header.help');
    return (
        <button
            type="button"
            onClick={() => {
                onShow();
                onClose();
            }}
            className={cn(
                CARD,
                'w-full p-4 text-start transition-colors',
                'bg-surface dark:bg-surface-secondary-dark',
                'hover:border-primary/50',
            )}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                    <p className="text-xs font-medium text-text dark:text-text-dark">
                        {t('setUp.action')}
                    </p>
                    <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                        {t('setUp.description')}
                    </p>
                </div>
                <ListChecks className="h-5 w-5 flex-shrink-0 text-text-secondary dark:text-text-secondary-dark" />
            </div>
        </button>
    );
}

export function HelpDrawer({
    open,
    onClose,
    onboarding,
    onShowChecklist,
    initialTab,
    initialTarget,
    articleRequest = 0,
}: HelpDrawerProps) {
    const t = useTranslations('dashboard.header.help');
    const tCommon = useTranslations('common.ui');
    const tManual = useTranslations('dashboard.helpCenter');

    const [activeTab, setActiveTab] = useState<HelpDrawerTab>(initialTab ?? 'manual');

    useEffect(() => {
        if (open && initialTarget) setActiveTab('manual');
        else if (open && initialTab) setActiveTab(initialTab);
    }, [open, initialTab, initialTarget, articleRequest]);

    const quickTips = [
        { icon: '1', text: t('quickTips.tip1') },
        { icon: '2', text: t('quickTips.tip2') },
        { icon: '3', text: t('quickTips.tip3') },
        { icon: '4', text: t('quickTips.tip4') },
    ];

    const keyboardShortcuts = [
        { keys: ['Ctrl', 'K'], label: t('shortcuts.palette') },
        { keys: ['/'], label: t('shortcuts.paletteSlash') },
        { keys: ['↑', '↓'], label: t('shortcuts.paletteNavigate') },
        { keys: ['Tab'], label: t('shortcuts.paletteFilter') },
        { keys: ['C'], label: t('shortcuts.newWork') },
        { keys: ['?'], label: t('shortcuts.help') },
    ];

    const faqs = [
        {
            q: t('faq.q1'),
            a: t('faq.a1'),
            steps: [t('faq.a1s1'), t('faq.a1s2'), t('faq.a1s3')],
            href: DOCS_URL,
        },
        {
            q: t('faq.q2'),
            a: t('faq.a2'),
            steps: [t('faq.a2s1'), t('faq.a2s2'), t('faq.a2s3')],
            href: `${DOCS_URL}/integrations`,
        },
        {
            q: t('faq.q3'),
            a: t('faq.a3'),
            steps: [t('faq.a3s1'), t('faq.a3s2'), t('faq.a3s3')],
            href: DOCS_URL,
        },
    ];

    const links = [
        { label: t('links.docs'), href: DOCS_URL, icon: BookOpen },
        { label: t('links.github'), href: GITHUB_URL, icon: Github },
        { label: t('links.issues'), href: ISSUES_URL, icon: Bug },
        { label: t('links.community'), href: DISCUSSIONS_URL, icon: MessageCircle },
    ];

    const hasSetupEntries = Boolean(onboarding || onShowChecklist);
    const setupEntries = hasSetupEntries ? (
        <div className="space-y-3">
            {onboarding && <OnboardingEntry onboarding={onboarding} onClose={onClose} />}
            {onShowChecklist && <ChecklistEntry onShow={onShowChecklist} onClose={onClose} />}
        </div>
    ) : null;

    const tabs = [
        { id: 'manual' as const, label: tManual('tabLabel') },
        { id: 'tips' as const, label: t('tabs.tips') },
        { id: 'shortcuts' as const, label: t('tabs.shortcuts') },
        { id: 'faq' as const, label: t('tabs.faq') },
        { id: 'resources' as const, label: t('tabs.resources') },
    ];

    return (
        <Transition show={open}>
            <Dialog onClose={onClose} className="relative z-50">
                {/* Backdrop */}
                <TransitionChild
                    enter="ease-out duration-300"
                    enterFrom="opacity-0"
                    enterTo="opacity-100"
                    leave="ease-in duration-200"
                    leaveFrom="opacity-100"
                    leaveTo="opacity-0"
                >
                    <div className="fixed inset-0 bg-black/50 dark:bg-black/70" />
                </TransitionChild>

                {/* Drawer */}
                <div className="fixed inset-0 overflow-hidden">
                    <div className="absolute inset-0 overflow-hidden">
                        <div className="pointer-events-none fixed inset-y-0 end-0 flex max-w-full ps-10">
                            <TransitionChild
                                enter="transform transition ease-in-out duration-300"
                                enterFrom="translate-x-full rtl:-translate-x-full"
                                enterTo="translate-x-0"
                                leave="transform transition ease-in-out duration-200"
                                leaveFrom="translate-x-0"
                                leaveTo="translate-x-full rtl:-translate-x-full"
                            >
                                <DialogPanel className="pointer-events-auto w-screen min-w-0 max-w-md">
                                    <div
                                        className={cn(
                                            'flex h-full flex-col',
                                            'bg-white dark:bg-surface-dark',
                                            'shadow-xl',
                                        )}
                                    >
                                        {/* Header */}
                                        <div
                                            className={cn(
                                                'shrink-0 px-6 pt-4',
                                                'border-b border-border dark:border-border-dark',
                                            )}
                                        >
                                            <div className="flex items-center justify-between">
                                                <DialogTitle
                                                    className={cn(
                                                        'text-base font-semibold',
                                                        'text-text dark:text-text-dark',
                                                    )}
                                                >
                                                    {t('title')}
                                                </DialogTitle>
                                                <button
                                                    onClick={onClose}
                                                    className={cn(
                                                        'p-2 rounded-md transition-colors',
                                                        'text-text-secondary dark:text-text-secondary-dark',
                                                        'hover:text-text dark:hover:text-text-dark',
                                                        'hover:bg-surface dark:hover:bg-surface-secondary-dark',
                                                    )}
                                                >
                                                    <X className="w-5 h-5" />
                                                    <span className="sr-only">
                                                        {tCommon('close')}
                                                    </span>
                                                </button>
                                            </div>
                                            <p className="mt-1 text-xs text-text-secondary dark:text-text-secondary-dark">
                                                {t('subtitle')}
                                            </p>

                                            {/* Tabs */}
                                            <div
                                                role="tablist"
                                                aria-label={t('title')}
                                                className="-mx-6 -mb-px mt-4 flex items-center gap-6 overflow-x-auto px-6"
                                            >
                                                {tabs.map((tab) => {
                                                    const active = activeTab === tab.id;
                                                    return (
                                                        <button
                                                            key={tab.id}
                                                            type="button"
                                                            role="tab"
                                                            aria-selected={active}
                                                            onClick={() => setActiveTab(tab.id)}
                                                            className={cn(
                                                                'relative whitespace-nowrap border-b-2 pb-2.5 pt-1',
                                                                'text-xs font-medium transition-colors',
                                                                active
                                                                    ? 'border-primary text-text dark:text-text-dark'
                                                                    : 'border-transparent text-text-secondary hover:text-text dark:text-text-secondary-dark dark:hover:text-text-dark',
                                                            )}
                                                        >
                                                            {tab.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Content. It scrolls below the header, so an article that
                                            scrolls to its start or a heading is never covered. */}
                                        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 space-y-7">
                                            {activeTab === 'manual' && (
                                                <HelpCenterPanel
                                                    key={articleRequest}
                                                    initialTarget={initialTarget}
                                                    onClose={onClose}
                                                    lead={setupEntries}
                                                />
                                            )}

                                            {activeTab === 'tips' && (
                                                <>
                                                    {setupEntries}

                                                    {/* Quick Tips */}
                                                    <section>
                                                        <SectionHeading icon={Lightbulb}>
                                                            {t('quickTips.title')}
                                                        </SectionHeading>
                                                        <ol className="px-1">
                                                            {quickTips.map((tip, index) => {
                                                                const isLast =
                                                                    index === quickTips.length - 1;
                                                                return (
                                                                    <li
                                                                        key={index}
                                                                        className="flex gap-3"
                                                                    >
                                                                        <div className="flex flex-col items-center">
                                                                            <span
                                                                                className={cn(
                                                                                    'flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full',
                                                                                    'text-[11px] font-semibold tabular-nums leading-none',
                                                                                    'bg-primary/10 text-primary ring-1 ring-inset ring-primary/15',
                                                                                )}
                                                                            >
                                                                                {tip.icon}
                                                                            </span>
                                                                            {!isLast && (
                                                                                <span
                                                                                    className="mt-1 w-px flex-1 bg-border dark:bg-border-dark"
                                                                                    aria-hidden="true"
                                                                                />
                                                                            )}
                                                                        </div>
                                                                        <span
                                                                            className={cn(
                                                                                'pt-0.5 text-xs leading-relaxed text-text dark:text-text-dark',
                                                                                !isLast && 'pb-4',
                                                                            )}
                                                                        >
                                                                            {tip.text}
                                                                        </span>
                                                                    </li>
                                                                );
                                                            })}
                                                        </ol>
                                                    </section>
                                                </>
                                            )}

                                            {activeTab === 'shortcuts' && (
                                                /* Keyboard Shortcuts */
                                                <section>
                                                    <SectionHeading icon={Keyboard}>
                                                        {t('shortcuts.title')}
                                                    </SectionHeading>
                                                    <div className={cn(CARD, DIVIDE)}>
                                                        {keyboardShortcuts.map(
                                                            (shortcut, index) => (
                                                                <div key={index} className={ROW}>
                                                                    <span className="text-xs text-text dark:text-text-dark">
                                                                        {shortcut.label}
                                                                    </span>
                                                                    <div className="flex items-center gap-1">
                                                                        {shortcut.keys.map(
                                                                            (key, keyIndex) => (
                                                                                <Fragment
                                                                                    key={`key-${keyIndex}`}
                                                                                >
                                                                                    <kbd
                                                                                        className={cn(
                                                                                            'min-w-[1.5rem] text-center px-1.5 py-0.5 rounded',
                                                                                            'text-[11px] font-medium',
                                                                                            'bg-surface dark:bg-surface-dark',
                                                                                            'border border-border dark:border-border-dark',
                                                                                            'text-text-secondary dark:text-text-secondary-dark',
                                                                                        )}
                                                                                    >
                                                                                        {key}
                                                                                    </kbd>
                                                                                    {keyIndex <
                                                                                        shortcut
                                                                                            .keys
                                                                                            .length -
                                                                                            1 && (
                                                                                        <span className="text-text-muted dark:text-text-muted-dark">
                                                                                            +
                                                                                        </span>
                                                                                    )}
                                                                                </Fragment>
                                                                            ),
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            ),
                                                        )}
                                                    </div>
                                                    <p className="mt-2 text-xs text-text-muted dark:text-text-muted-dark">
                                                        {t('shortcuts.hint')}
                                                    </p>
                                                </section>
                                            )}

                                            {activeTab === 'faq' && (
                                                /* FAQ */
                                                <section>
                                                    <SectionHeading>
                                                        {t('faq.title')}
                                                    </SectionHeading>
                                                    <div className="space-y-2">
                                                        {faqs.map((faq, index) => (
                                                            <Disclosure key={index}>
                                                                {({ open }) => (
                                                                    <div className={CARD}>
                                                                        <DisclosureButton
                                                                            className={cn(
                                                                                'flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start',
                                                                                'transition-colors',
                                                                                'hover:bg-surface dark:hover:bg-surface-secondary-dark',
                                                                            )}
                                                                        >
                                                                            <span className="text-xs font-medium text-text dark:text-text-dark">
                                                                                {faq.q}
                                                                            </span>
                                                                            <ChevronDown
                                                                                className={cn(
                                                                                    'h-4 w-4 flex-shrink-0 transition-transform',
                                                                                    'text-text-muted dark:text-text-muted-dark',
                                                                                    open &&
                                                                                        'rotate-180',
                                                                                )}
                                                                                aria-hidden="true"
                                                                            />
                                                                        </DisclosureButton>
                                                                        <DisclosurePanel className="border-t border-border px-4 py-2.5 text-xs leading-relaxed text-text-secondary dark:border-border-dark dark:text-text-secondary-dark">
                                                                            {faq.a}
                                                                            <ol className="mt-3 space-y-2.5">
                                                                                {faq.steps.map(
                                                                                    (
                                                                                        step,
                                                                                        stepIndex,
                                                                                    ) => (
                                                                                        <li
                                                                                            key={
                                                                                                stepIndex
                                                                                            }
                                                                                            className="flex items-start gap-2.5"
                                                                                        >
                                                                                            <span
                                                                                                className={cn(
                                                                                                    'flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full',
                                                                                                    'text-[10px] font-semibold tabular-nums leading-none',
                                                                                                    'bg-primary/10 text-primary ring-1 ring-inset ring-primary/15',
                                                                                                )}
                                                                                            >
                                                                                                {stepIndex +
                                                                                                    1}
                                                                                            </span>
                                                                                            <span className="text-text dark:text-text-dark">
                                                                                                {
                                                                                                    step
                                                                                                }
                                                                                            </span>
                                                                                        </li>
                                                                                    ),
                                                                                )}
                                                                            </ol>
                                                                            {faq.href && (
                                                                                <a
                                                                                    href={faq.href}
                                                                                    target="_blank"
                                                                                    rel="noopener noreferrer"
                                                                                    className={cn(
                                                                                        'mt-2 inline-flex items-center gap-1 font-medium',
                                                                                        'text-primary hover:underline dark:text-primary-dark',
                                                                                    )}
                                                                                >
                                                                                    {t(
                                                                                        'faq.learnMore',
                                                                                    )}
                                                                                    <ExternalLink
                                                                                        className="h-3 w-3"
                                                                                        aria-hidden="true"
                                                                                    />
                                                                                </a>
                                                                            )}
                                                                        </DisclosurePanel>
                                                                    </div>
                                                                )}
                                                            </Disclosure>
                                                        ))}
                                                    </div>
                                                </section>
                                            )}

                                            {activeTab === 'resources' && (
                                                <>
                                                    {/* Resources */}
                                                    <section>
                                                        <SectionHeading>
                                                            {t('links.title')}
                                                        </SectionHeading>
                                                        <div className={cn(CARD, DIVIDE)}>
                                                            {links.map((link, index) => (
                                                                <a
                                                                    key={index}
                                                                    href={link.href}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className={cn(
                                                                        ROW,
                                                                        'transition-colors',
                                                                        'hover:bg-surface dark:hover:bg-surface-secondary-dark',
                                                                    )}
                                                                >
                                                                    <span className="flex items-center gap-3">
                                                                        <link.icon className="w-4 h-4 text-text-secondary dark:text-text-secondary-dark" />
                                                                        <span className="text-xs font-medium text-text dark:text-text-dark">
                                                                            {link.label}
                                                                        </span>
                                                                    </span>
                                                                    <ExternalLink className="w-3.5 h-3.5 text-text-muted dark:text-text-muted-dark" />
                                                                </a>
                                                            ))}
                                                        </div>
                                                    </section>

                                                    {/* Support */}
                                                    <section>
                                                        <div
                                                            className={cn(
                                                                'rounded-xl border border-primary/20 bg-primary/5 p-4',
                                                            )}
                                                        >
                                                            <div className="flex items-start gap-3">
                                                                <LifeBuoy className="h-5 w-5 flex-shrink-0 text-primary" />
                                                                <div className="space-y-1">
                                                                    <p className="text-xs font-semibold text-text dark:text-text-dark">
                                                                        {t('support.title')}
                                                                    </p>
                                                                    <p className="text-xs leading-relaxed text-text-secondary dark:text-text-secondary-dark">
                                                                        {t('support.description')}
                                                                    </p>
                                                                    <a
                                                                        href={DISCUSSIONS_URL}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className={cn(
                                                                            'mt-1 inline-flex items-center gap-1',
                                                                            'text-xs font-medium text-primary',
                                                                            'hover:underline',
                                                                        )}
                                                                    >
                                                                        {t('support.action')}
                                                                        <ExternalLink className="h-3 w-3" />
                                                                    </a>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </section>

                                                    {/* System */}
                                                    <section>
                                                        <SectionHeading icon={Server}>
                                                            {t('system.title')}
                                                        </SectionHeading>
                                                        <div className={cn(CARD, DIVIDE)}>
                                                            <div className={ROW}>
                                                                <span className="flex items-center gap-2 text-xs text-text dark:text-text-dark">
                                                                    <span className="h-2 w-2 rounded-full bg-green-500" />
                                                                    {t('system.operational')}
                                                                </span>
                                                                {STATUS_URL && (
                                                                    <a
                                                                        href={STATUS_URL}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="text-text-muted transition-colors hover:text-primary dark:text-text-muted-dark"
                                                                    >
                                                                        <ExternalLink className="h-3.5 w-3.5" />
                                                                    </a>
                                                                )}
                                                            </div>
                                                            <div className={ROW}>
                                                                <span className="text-xs text-text-secondary dark:text-text-secondary-dark">
                                                                    {t('system.environment')}
                                                                </span>
                                                                <span className="text-xs font-medium capitalize text-text dark:text-text-dark">
                                                                    {APP_ENV}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </section>
                                                </>
                                            )}
                                        </div>

                                        {/* Footer */}
                                        <div
                                            className={cn(
                                                'px-6 py-4',
                                                'border-t border-border dark:border-border-dark',
                                                'bg-surface dark:bg-surface-secondary-dark',
                                            )}
                                        >
                                            <p className="text-xs text-text-muted dark:text-text-muted-dark text-center">
                                                {t('version', {
                                                    version:
                                                        process.env.NEXT_PUBLIC_APP_VERSION ||
                                                        '1.0.0',
                                                })}
                                            </p>
                                        </div>
                                    </div>
                                </DialogPanel>
                            </TransitionChild>
                        </div>
                    </div>
                </div>
            </Dialog>
        </Transition>
    );
}
