'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowRight, Check } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { useMounted } from '@/lib/hooks/use-mounted';
import { ROUTES } from '@/lib/constants';
import { useOnboardingFlow, type WizardStep } from './useOnboardingFlow';
import { WizardFooter } from './WizardFooter';
import { WelcomeStep } from './steps/WelcomeStep';
import { ChoiceStep } from './steps/ChoiceStep';
import { ConfigStep } from './steps/ConfigStep';
import { PluginsCatalogStep } from './steps/PluginsCatalogStep';
import { ProfileStep } from './steps/ProfileStep';
import { RosterStep } from './steps/RosterStep';
import { CommunicationStep, SLACK_CONNECTOR_PLUGIN_ID } from './steps/CommunicationStep';
import { discordPluginOf } from './steps/discord-webhook';
import { CreateWorkStep, type QuickCreateStarted } from './steps/CreateWorkStep';
import { CaptchaBox } from './CaptchaBox';
import { useTurnstile } from './use-turnstile';
import { AI_ICONS, DB_ICONS, DEPLOY_ICONS, STORAGE_ICONS } from './brand-icons';
import { trackOnboardingEvent } from '@/app/actions/onboarding/track';
import { completeOnboarding, patchOnboardingState } from '@/app/actions/onboarding/state';
import { getOnboardingPluginStatuses } from '@/app/actions/dashboard/onboarding';
import type {
    OnboardingAiChoice,
    OnboardingCatalogResponse,
    OnboardingDbChoice,
    OnboardingDeployChoice,
    OnboardingDesktopChoice,
    OnboardingStateResponse,
    OnboardingStorageChoice,
} from '@ever-works/contracts/api';
import type { UserPlugin } from '@/lib/api/plugins';
import type { OAuthConnectionInfo } from '@/lib/api/plugins-capabilities/oauth';
import type { GitProviderConnectionInfo } from '@/lib/api/plugins-capabilities/git-providers';
import type { PluginDeviceAuthStatus } from '@/lib/api/plugins-capabilities/device-auth';
import { quickCreateSlugFromPrompt } from '@/lib/works/work-slug.shared';
import {
    forgetFirstRun,
    readFirstRun,
    saveFirstRun,
    updateFirstRun,
    type FirstRun,
} from './first-run-memory';
import {
    newCorrelationId,
    readCorrelationId,
    readPromptHandoff,
    withoutLinkLines,
} from './prompt-handoff';
import { useCatalogCardTexts } from './use-catalog-card-texts';
import type { ResumedRun, StartedWork } from './generation-console';
import { SaveAccountStrip } from '@/components/anonymous/SaveAccountStrip';
import { useAnonymousAccount } from '@/lib/anonymous/anonymous-account-context';
import { loadNewVersion, PAGE_IS_LEAVING } from '@/lib/utils/load-new-version';
import { findLostStart, LONGEST_CREATION_MS } from './lost-start';
import { START_RUNNING_CODE } from '@/lib/works/start-refusal';
import type { quickCreateWorkAction } from '@/app/actions/works/quick-create';
import type { QuickCreateWorkResponse } from '@/lib/api/works';
import { fetchWorkStatusFromApi, type FetchWorkStatus } from './use-generation-console';
import type { ConnectSuggestion } from '@/lib/ever-platform/licence-suggestions';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

export interface EverWorksOnboardingWizardProps {
    readonly open: boolean;
    readonly initialState: OnboardingStateResponse;
    readonly catalog: OnboardingCatalogResponse;
    readonly plugins: ReadonlyArray<UserPlugin>;
    readonly initialConnections: Record<
        string,
        OAuthConnectionInfo | GitProviderConnectionInfo | null
    >;
    readonly initialDeviceAuthStatuses: Record<string, PluginDeviceAuthStatus | null>;
    /**
     * A self-hosted installation, for a person who can connect it to Ever
     * Platform: the optional card of the Welcome step. `null` (the default)
     * for everyone else. Never a step of its own, and nothing waits for it.
     */
    readonly connectSuggestion?: ConnectSuggestion | null;
    /**
     * Set only on the standalone /onboarding page: after a reload or Back, the prompt and the
     * Work of this account are there again. The dashboard's copy of the wizard keeps nothing.
     */
    readonly accountId?: string;
    readonly onClose: () => void;
    /**
     * "Open your Work" from the generation console. `href` is where to land
     * (the Generator tab while it runs). When absent, the wizard closes and
     * routes there itself.
     */
    readonly onOpenWork?: (work: StartedWork, href: string) => void;
}

/**
 * v2 onboarding wizard — choice-driven flow (Welcome → AI → Storage →
 * Deploy → Plugins → Create Work). Server-authoritative state, telemetry
 * via server action, Back / Skip / Refresh footer controls.
 */
export function EverWorksOnboardingWizard({
    open,
    initialState,
    catalog,
    plugins,
    initialConnections,
    initialDeviceAuthStatuses,
    connectSuggestion = null,
    accountId,
    onClose,
    onOpenWork,
}: EverWorksOnboardingWizardProps) {
    const t = useTranslations('onboarding.setup');
    const answerOf = useAnswerOf();
    const mounted = useMounted();
    const router = useRouter();
    // EW-617: set only on the standalone /onboarding page for a temporary account. The wizard
    // is a modal there, so the "save your account" strip sits inside it; the dashboard's copy
    // of the wizard has no provider and shows none (its own strip is above the header).
    const saveAccountStrip = useAnonymousAccount();

    const pluginsById = useMemo(() => {
        const map: Record<string, UserPlugin> = {};
        plugins.forEach((p) => {
            map[p.pluginId] = p;
        });
        return map;
    }, [plugins]);

    const [connections, setConnections] = useState(initialConnections);
    const [deviceAuthStatuses, setDeviceAuthStatuses] = useState(initialDeviceAuthStatuses);
    const [isStatusLoading, setIsStatusLoading] = useState(false);

    // EW-617 G7 — Turnstile token producer. getToken() asks on demand
    // before each captcha-gated API call, in the <CaptchaBox> below when
    // Cloudflare wants a click. No-ops cleanly when the server's
    // CAPTCHA_PROVIDER is unset.
    const turnstile = useTurnstile();

    const [resumed] = useState(() => runToResume(accountId));

    // EW-617 G8 — correlation UUID minted on wizard mount, threaded
    // into telemetry events server-side so ops can trace the full
    // funnel (landing → wizard → work created → deploy ready). If the
    // landing page (G1) handed off a `corrId=…` in the URL hash, we
    // re-use it so the funnel chain is continuous from
    // `landing_prompt_submit` onwards.
    const correlationId = useMemo(() => {
        const fromHash =
            typeof window === 'undefined' ? null : readCorrelationId(window.location.hash);
        return fromHash ?? resumed?.correlationId ?? newCorrelationId();
    }, [resumed]);

    const flow = useOnboardingFlow({
        initial: initialState,
        catalog,
        patchState: async (patch) => {
            const result = await answerOf(patchOnboardingState(patch), { canRepeat: true });
            // If the server-action wrapper reports `success: false` (e.g. API
            // 4xx/5xx, validation error), surface it so the user knows their
            // progress wasn't saved. Silent failures previously let the user
            // click through the whole wizard with nothing persisted.
            if (!result.success) {
                toast.error(result.error ?? t('saveFailed'));
            }
        },
        trackEvent: (event, props) => {
            void trackOnboardingEvent(event, props);
        },
        onClose,
        markCompleted: () => {
            void completeOnboarding();
        },
    });

    // EW-617 G4 + G1 — landing-page hand-off. When the wizard mounts and
    // the URL carries `#prompt=…` (or the older `?prompt=…`), the visitor
    // already said what they want: they get the prompt-first quick start
    // (Idea → Generate → Open your Work) with the defaults named, and the
    // generation starts by itself (`autoStart` below: they pressed Start on the
    // home page already). Until it starts, "Customize setup" opens the full
    // wizard. Removing the hand-off from the URL below is also what keeps a
    // reload or Back from starting a second Work; the tab's first run (`resumed`)
    // is what brings the prompt back then. This used to jump straight to
    // step 11 of 11 with every earlier step shown as done, which read as the
    // wizard skipping itself. Once per mount, and only while open: the
    // dashboard mounts this wizard closed on every page, and pages such as
    // `/tasks/new?prompt=…` and `/agents/new?prompt=…` own their `prompt`.
    //
    // Security: the prompt is read from an attacker-controllable URL before it
    // is stored in wizard state, persisted and rendered; `readPromptHandoff`
    // sanitises and bounds it (control chars stripped, 5000-char cap — the same
    // limit the contract and QuickCreateWorkDto enforce).
    const promptHydratedRef = useRef(false);
    const filesNoteRef = useRef<string | undefined>(undefined);
    const leftFilesRef = useRef<readonly string[]>([]);
    const notAddedText = useCallback(
        (names: readonly string[]) => t('quickStart.filesNotAdded', { names: names.join(', ') }),
        [t],
    );
    const [promptNotes, setPromptNotes] = useState<readonly string[]>([]);
    const [fileNotes, setFileNotes] = useState<readonly string[]>([]);
    const startQuickStart = flow.startQuickStart;
    useEffect(() => {
        if (!mounted || !open || promptHydratedRef.current) return;
        if (typeof window === 'undefined') return;
        promptHydratedRef.current = true;
        const handoff = readPromptHandoff(window.location.href);
        const opening = resumed ?? handoff;
        if (!opening) return;

        const { prompt, kind, filesNote } = opening;
        filesNoteRef.current = filesNote;
        startQuickStart(prompt, kind);
        if (accountId && !resumed) {
            saveFirstRun({ accountId, prompt, kind, filesNote, correlationId });
        }
        if (!handoff) return;

        const { shortened, filesLeft, leftFiles = [] } = handoff;
        leftFilesRef.current = leftFiles;
        if (shortened) setPromptNotes([t('quickStart.promptShortened')]);
        setFileNotes([
            ...(handoff.filesNote ? [t('quickStart.filesComing')] : []),
            ...(filesLeft ? [t('quickStart.filesLeft')] : []),
            ...(leftFiles.length > 0 ? [notAddedText(leftFiles)] : []),
        ]);

        // Strip what the hand-off consumed (prompt, corrId, type, repos, attachments, files) so a reload
        // doesn't re-trigger it and the prompt doesn't leak to analytics
        // referers. corrId was already read into `correlationId` above.
        window.history.replaceState({}, '', handoff.cleanedHref);
    }, [accountId, correlationId, mounted, notAddedText, open, resumed, startQuickStart, t]);

    // A started generation pins the wizard to its console: leaving the step
    // would drop the live view, and the Work exists now.
    const [runBusy, setRunBusy] = useState(false);
    const [startedWork, setStartedWork] = useState<StartedWork | null>(resumed?.work ?? null);
    const runLocked = runBusy || startedWork !== null;
    const finishFlow = flow.finish;

    const openWork = useCallback(
        (work: StartedWork, href: string) => {
            updateFirstRun({ opened: true });
            if (onOpenWork) {
                onOpenWork(work, href);
                return;
            }
            onClose();
            router.push(href);
        },
        [onClose, onOpenWork, router],
    );

    // Closing the dialog once the Work exists goes to the Work, not back to
    // an empty dashboard.
    const handleDismiss = useCallback(() => {
        if (startedWork) {
            openWork(
                startedWork,
                ROUTES.DASHBOARD_WORK_GENERATOR(encodeURIComponent(startedWork.id)),
            );
            return;
        }
        // Closed before the generation was asked for: Back must not start it by itself.
        updateFirstRun({ tried: true });
        onClose();
    }, [onClose, openWork, startedWork]);

    // A "Try again" after a failed run starts another generation; onboarding is
    // completed (and `onboarding_completed` sent) for the first one only.
    const onboardingCompletedRef = useRef(Boolean(resumed?.work));
    const { handoffKind } = flow;
    const startedPrompt = flow.state.prompt;
    const handleGenerationStarted = useCallback(
        (work: StartedWork) => {
            setStartedWork(work);
            if (accountId) {
                // Written whole: "Customize setup" dropped what was kept before.
                saveFirstRun({
                    accountId,
                    prompt: startedPrompt || work.name,
                    kind: handoffKind,
                    correlationId,
                    tried: true,
                    work,
                    startedAt: new Date().toISOString(),
                });
            }
            if (onboardingCompletedRef.current) return;
            onboardingCompletedRef.current = true;
            // Onboarding is done; the wizard stays open on the console.
            finishFlow({ close: false });
        },
        [accountId, correlationId, finishFlow, handoffKind, startedPrompt],
    );

    const refreshConnections = async (pluginId?: string) => {
        const target = pluginId ? plugins.filter((p) => p.pluginId === pluginId) : plugins;
        if (target.length === 0) return;
        setIsStatusLoading(true);
        try {
            const result = await answerOf(
                getOnboardingPluginStatuses(
                    target.map((p) => ({ pluginId: p.pluginId, capabilities: p.capabilities })),
                ),
                { canRepeat: true },
            );
            if (result.success && result.data) {
                setConnections((prev) => ({ ...prev, ...result.data!.connections }));
                setDeviceAuthStatuses((prev) => ({
                    ...prev,
                    ...result.data!.deviceAuthStatuses,
                }));
            }
        } finally {
            setIsStatusLoading(false);
        }
    };

    /** Goes on with the Work of a start whose own answer does not name it. */
    const followStart = async (waitedMs: number): ReturnType<typeof quickCreateWorkAction> => {
        const work = await findLostStart(correlationId, waitedMs);
        if (!work) return { success: false, error: t('console.errors.start') };
        const generation = { historyId: '', message: '' };
        return { success: true, data: { status: 'pending', work, generation } };
    };

    /**
     * Sends the start. A page older than the server is loaded again and then starts by itself.
     * When any other start gets no answer, or was sent before and is still creating its Work, that
     * Work is looked for.
     */
    const askForWork = async (
        input: Parameters<typeof quickCreateWorkAction>[0],
    ): ReturnType<typeof quickCreateWorkAction> => {
        const askedAt = Date.now();
        try {
            const actions = await import('@/app/actions/works/quick-create');
            const answer = await actions.quickCreateWorkAction(input);
            if (answer.code !== START_RUNNING_CODE) return answer;
            return await followStart(LONGEST_CREATION_MS);
        } catch (error) {
            if (accountId && loadNewVersion(error)) {
                saveFirstRun({
                    accountId,
                    prompt: input.prompt,
                    kind: handoffKind,
                    filesNote: input.filesNote,
                    correlationId,
                });
                return PAGE_IS_LEAVING;
            }
            return followStart(Date.now() - askedAt);
        }
    };

    /** The console of the standalone page goes on in the new version: the tab remembers its Work. */
    const fetchWorkStatus: FetchWorkStatus = async (workId) => {
        try {
            return await fetchWorkStatusFromApi(workId);
        } catch (error) {
            if (!accountId || !loadNewVersion(error)) throw error;
            return PAGE_IS_LEAVING;
        }
    };

    /** Says under the prompt which of the announced files the new Work really has. */
    const noteAddedFiles = (files: QuickCreateWorkResponse['files']) => {
        const comingText = t('quickStart.filesComing');
        if (!files) {
            // A start whose own answer got lost: nobody told the page whether a file was left out.
            setFileNotes((notes) => notes.filter((note) => note !== comingText));
            return;
        }
        const names = [...leftFilesRef.current, ...files.left];
        // The API refuses the whole note when it is more than an hour old, and then names no file.
        const isNoteRefused = files.added === 0 && files.left.length === 0;
        setFileNotes([
            ...(files.added > 0 ? [comingText] : []),
            ...(isNoteRefused ? [t('quickStart.filesLeft')] : []),
            ...(names.length > 0 ? [notAddedText(names)] : []),
        ]);
    };

    // EW-617 G4: anonymous + claimed users alike can one-click finish. The
    // endpoint reads provider defaults from onboarding state.
    const quickCreate = async (prompt: string): Promise<QuickCreateStarted> => {
        // EW-617 G7: fetch a fresh Turnstile token right before the call.
        // Empty when captcha is disabled — server is OK with that.
        const captchaToken = await turnstile.getToken();
        // EW-617 G8 — funnel step 3: wizard finished. Fire-and-forget; never
        // blocks the user flow.
        void import('@/app/actions/telemetry/funnel').then(({ emitFunnelEventAction }) =>
            emitFunnelEventAction({
                event: 'zero_friction.wizard_finished',
                funnelStep: 3,
                correlationId,
                extra: {
                    isAnonymous: false,
                    aiChoice: flow.state.ai.choice,
                    storageChoice: flow.state.storage.choice,
                    deployChoice: flow.state.deploy.choice,
                },
            }),
        );
        updateFirstRun({ prompt, tried: true });
        const subject = withoutLinkLines(prompt);
        const result = await askForWork({
            slug: slugifyPrompt(subject),
            name: deriveNameFromPrompt(subject),
            description: prompt.slice(0, 500),
            prompt,
            organization: false,
            deployProvider: flow.state.deploy.choice,
            storageProvider: flow.state.storage.choice,
            // The chip picked on the home page ("Directory Website" → directory).
            ...(handoffKind ? { kind: handoffKind } : {}),
            captchaToken: captchaToken || undefined,
            correlationId,
            ...(filesNoteRef.current ? { filesNote: filesNoteRef.current } : {}),
        });
        if (!result.success) {
            // The message is in the page's language, so the code tells the console what went wrong.
            throw new Error(result.error ?? t('console.errors.start'), { cause: result.code });
        }
        noteAddedFiles(result.data?.files);
        return {
            workId: result.data?.work.id,
            workSlug: result.data?.work.slug,
            workName: result.data?.work.name,
            generationHistoryId: result.data?.generation.historyId,
        };
    };

    const runHandlers: RunHandlers = {
        onBusyChange: setRunBusy,
        onGenerationStarted: handleGenerationStarted,
        onWorkMissing: forgetStartedWork,
        onOpenWork: openWork,
    };

    if (!mounted || !open) return null;

    const quickStart = flow.quickStart;
    const stepIndex = flow.stepIndex;
    const progressPercent = Math.round(((stepIndex + 1) / flow.steps.length) * 100);
    const currentStep = flow.currentStep;
    const isConfigStep = isConfigKind(currentStep.kind);

    const skipLabel = isConfigStep
        ? t('footer.skipStep')
        : currentStep.kind === 'plugins-catalog'
          ? t('footer.skipForNow')
          : flow.isLastStep
            ? t('footer.finishLater')
            : t('footer.skipStep');

    const nextLabel = flow.isLastStep ? t('footer.finish') : t('footer.next');
    const kindLabel = handoffKind ? t(`kinds.${handoffKind}`) : undefined;

    return (
        <Dialog open={open} onOpenChange={(next) => !next && handleDismiss()}>
            <DialogContent className="max-w-5xl p-0 overflow-hidden rounded-lg shadow-2xl">
                {saveAccountStrip && <SaveAccountStrip {...saveAccountStrip} />}
                {quickStart ? null : (
                    <div
                        className={cn(
                            'start-0 end-0 h-[3px] bg-border dark:bg-border-dark z-10',
                            // Under the strip when there is one, instead of painting over its top edge.
                            saveAccountStrip ? 'relative' : 'absolute top-0 rounded-t-lg',
                        )}
                    >
                        <div
                            className="h-full w-full origin-left rtl:origin-right bg-text dark:bg-white/70 transition-transform duration-500 ease-out rounded-t-2xl"
                            style={{ transform: `scaleX(${progressPercent / 100})` }}
                        />
                    </div>
                )}

                <div className="grid grid-cols-1 gap-0 md:grid-cols-[260px_minmax(0,1fr)] min-h-[88dvh]">
                    {quickStart ? null : (
                        <SideNav
                            steps={flow.steps}
                            activeIndex={stepIndex}
                            onJump={flow.jumpTo}
                            locked={runLocked}
                            onClose={handleDismiss}
                        />
                    )}

                    <section className="flex min-w-0 flex-col">
                        <div className="flex-1 overflow-y-auto px-8 pt-10 pb-6">
                            {quickStart ? (
                                <CreateWorkStep
                                    onLeave={() => flow.finish()}
                                    prompt={flow.state.prompt}
                                    onPromptChange={(prompt) => {
                                        flow.setPrompt(prompt);
                                        updateFirstRun({ prompt });
                                    }}
                                    intro={t('quickStart.intro')}
                                    promptNotes={[...promptNotes, ...fileNotes]}
                                    kindLabel={kindLabel}
                                    onQuickCreate={flow.state.prompt ? quickCreate : undefined}
                                    // Only the home-page hand-off opens the quick start, so
                                    // this visitor already pressed Start: generate without
                                    // a second click, once the captcha script has loaded
                                    // or turned out to be blocked. After a reload it never
                                    // starts what was already asked for.
                                    autoStart={turnstile.ready && !resumed?.tried}
                                    resumed={resumedRunOf(resumed)}
                                    fetchWorkStatus={fetchWorkStatus}
                                    {...runHandlers}
                                />
                            ) : (
                                <StepBody
                                    step={currentStep}
                                    flow={flow}
                                    catalog={catalog}
                                    pluginsById={pluginsById}
                                    connections={connections}
                                    deviceAuthStatuses={deviceAuthStatuses}
                                    isStatusLoading={isStatusLoading}
                                    quickCreate={quickCreate}
                                    kindLabel={kindLabel}
                                    runHandlers={runHandlers}
                                    connectSuggestion={connectSuggestion}
                                    onPluginConnected={(pluginId) =>
                                        void refreshConnections(pluginId)
                                    }
                                />
                            )}
                        </div>
                        {/* Inside the dialog, which keeps every click outside of it from working,
                            and outside the scrolling part, so that it is always in sight. */}
                        <CaptchaBox box={turnstile.box} className="px-4 pb-6" />
                        {quickStart ? null : (
                            <WizardFooter
                                stepIndex={stepIndex}
                                totalSteps={flow.steps.length}
                                canGoBack={flow.canGoBack && !runLocked}
                                nextLabel={nextLabel}
                                skipLabel={skipLabel}
                                showSkip={!flow.isLastStep || isConfigStep}
                                showNext={!flow.isLastStep}
                                showRefresh={isConfigStep}
                                refreshing={isStatusLoading}
                                onBack={flow.goBack}
                                onSkip={() => {
                                    if (flow.isLastStep) {
                                        flow.finish({ dismissed: true });
                                        return;
                                    }
                                    flow.skip();
                                }}
                                onRefresh={() => {
                                    flow.refresh();
                                    const pluginId = pluginIdForStep(currentStep, flow.state);
                                    void refreshConnections(pluginId);
                                }}
                                onNext={() => {
                                    if (flow.isLastStep) {
                                        flow.finish();
                                        return;
                                    }
                                    flow.goNext();
                                }}
                            />
                        )}
                    </section>

                    {quickStart ? (
                        <QuickStartNav
                            catalog={catalog}
                            state={flow.state}
                            stage={startedWork ? 'open' : runBusy ? 'generating' : 'generate'}
                            fullStepCount={flow.steps.length}
                            canCustomize={!runLocked}
                            onCustomize={() => {
                                forgetFirstRun();
                                flow.customizeSetup();
                            }}
                            onClose={handleDismiss}
                        />
                    ) : null}
                </div>
            </DialogContent>
        </Dialog>
    );
}

interface RunHandlers {
    readonly onBusyChange: (busy: boolean) => void;
    readonly onGenerationStarted: (work: StartedWork) => void;
    readonly onWorkMissing: () => void;
    readonly onOpenWork: (work: StartedWork, href: string) => void;
}

/** The run this tab was busy with, unless the address brings a new prompt. */
function runToResume(accountId: string | undefined): FirstRun | null {
    if (typeof window === 'undefined' || !accountId) return null;
    const run = readFirstRun(accountId);
    if (!run) return null;

    const { hash, href } = window.location;
    const isAnotherPrompt = readHashParam(hash, 'corrId') !== run.correlationId;
    if (readPromptHandoff(href) && isAnotherPrompt) return null;
    return run;
}

/** The prompt stays: a reload shows it again, ready to be generated anew. */
function forgetStartedWork(): void {
    updateFirstRun({ work: undefined, startedAt: undefined, opened: undefined });
}

function resumedRunOf(run: FirstRun | null): ResumedRun | undefined {
    if (!run?.work) return undefined;
    return { work: run.work, startedAt: run.startedAt, opened: run.opened };
}

// ─── Subcomponents ─────────────────────────────────────────────────────────

/**
 * The prompt-first quick start's side panel: a three-stage path instead of
 * the eleven wizard steps, the defaults the Work will be created with, and
 * the way into the full wizard. It follows the step in the document, so a
 * phone shows the running generation first; from `md` on it stands beside it.
 */
function QuickStartNav({
    catalog,
    state,
    stage,
    fullStepCount,
    canCustomize,
    onCustomize,
    onClose,
}: {
    catalog: OnboardingCatalogResponse;
    state: ReturnType<typeof useOnboardingFlow>['state'];
    stage: 'generate' | 'generating' | 'open';
    fullStepCount: number;
    canCustomize: boolean;
    onCustomize: () => void;
    onClose: () => void;
}) {
    const t = useTranslations('onboarding.setup.quickStart');
    const translateCards = useCatalogCardTexts();
    const stages: Array<{ label: string; status: 'done' | 'active' | 'todo' }> = [
        { label: t('idea'), status: 'done' },
        {
            label: stage === 'generating' ? t('generating') : t('generate'),
            status: stage === 'open' ? 'done' : 'active',
        },
        { label: t('open'), status: stage === 'open' ? 'active' : 'todo' },
    ];
    const defaults = [
        { label: t('ai'), value: cardTitle(translateCards('ai', catalog.ai), state.ai.choice) },
        {
            label: t('storage'),
            value: cardTitle(translateCards('storage', catalog.storage), state.storage.choice),
        },
        {
            label: t('hosting'),
            value: cardTitle(translateCards('deploy', catalog.deploy), state.deploy.choice),
        },
    ];

    return (
        <aside
            data-testid="onboarding-quick-start"
            className="relative flex flex-col bg-surface-secondary/50 dark:bg-surface-secondary-dark/60 border-t border-border dark:border-border-dark md:order-first md:border-t-0 md:border-e"
        >
            <div className="px-5 pt-8 pb-5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted dark:text-text-muted-dark bg-surface-secondary dark:bg-white/5 px-2.5 py-1 rounded-full mb-3">
                    {t('badge')}
                </span>
                <h2 className="text-sm font-semibold text-text dark:text-text-dark leading-snug">
                    {t('title')}
                </h2>
                <p className="text-[11px] leading-relaxed mt-1 text-text-muted dark:text-text-muted-dark">
                    {t('description')}
                </p>
            </div>
            <ol className="px-3 pb-2 space-y-0.5" aria-label={t('progress')}>
                {stages.map((item, index) => (
                    <li
                        key={item.label}
                        aria-current={item.status === 'active' ? 'step' : undefined}
                        className={cn(
                            'flex items-center gap-3 rounded-lg px-3 py-2.5',
                            item.status === 'active' && 'bg-surface dark:bg-white/5',
                        )}
                    >
                        <span
                            className={cn(
                                'flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold',
                                item.status === 'active'
                                    ? 'bg-text dark:bg-white text-white dark:text-black'
                                    : item.status === 'done'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                      : 'border border-border dark:border-border-dark text-text-muted dark:text-text-muted-dark',
                            )}
                        >
                            {item.status === 'done' ? (
                                <Check className="h-3.5 w-3.5" aria-label={t('done')} />
                            ) : (
                                index + 1
                            )}
                        </span>
                        <span
                            className={cn(
                                'text-sm',
                                item.status === 'active'
                                    ? 'font-medium text-text dark:text-text-dark'
                                    : 'text-text-secondary dark:text-text-secondary-dark',
                            )}
                        >
                            {item.label}
                        </span>
                    </li>
                ))}
            </ol>
            <dl
                data-testid="onboarding-quick-start-defaults"
                className="mx-5 mt-3 space-y-1.5 rounded-lg border border-border dark:border-border-dark px-3 py-3 text-xs"
            >
                {defaults.map((row) => (
                    <div key={row.label} className="flex items-baseline justify-between gap-3">
                        <dt className="text-text-muted dark:text-text-muted-dark">{row.label}</dt>
                        <dd className="truncate text-end text-text dark:text-text-dark">
                            {row.value}
                        </dd>
                    </div>
                ))}
            </dl>
            {canCustomize ? (
                <div className="px-5 pt-3">
                    <button
                        type="button"
                        data-testid="onboarding-quick-start-customize"
                        onClick={onCustomize}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary dark:text-text-secondary-dark hover:text-text dark:hover:text-text-dark hover:underline"
                    >
                        {t('customize', { count: fullStepCount })}
                        <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
                    </button>
                </div>
            ) : null}
            <div className="px-3 py-2 mt-auto border-t border-border dark:border-border-dark">
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onClose}
                    className="w-4/5 mx-auto text-xs py-2.5 text-text-muted dark:text-text-muted-dark hover:text-text dark:hover:text-text-dark"
                >
                    {t('close')}
                </Button>
            </div>
        </aside>
    );
}

function cardTitle(
    cards: ReadonlyArray<{ choice: string; title: string }>,
    choice: string,
): string {
    return cards.find((card) => card.choice === choice)?.title ?? choice;
}

function SideNav({
    steps,
    activeIndex,
    onJump,
    locked = false,
    onClose,
}: {
    steps: WizardStep[];
    activeIndex: number;
    onJump: (index: number) => void;
    /** While a generation runs from the last step, the steps cannot be left. */
    locked?: boolean;
    onClose: () => void;
}) {
    const t = useTranslations('onboarding.setup');

    return (
        <aside className="relative flex flex-col bg-surface-secondary/50 dark:bg-surface-secondary-dark/60 border-e border-border dark:border-border-dark">
            <div className="px-5 pt-8 pb-5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted dark:text-text-muted-dark bg-surface-secondary dark:bg-white/5 px-2.5 py-1 rounded-full mb-3">
                    {t('badge')}
                </span>
                <h2 className="text-sm font-semibold text-text dark:text-text-dark leading-snug">
                    {t('title')}
                </h2>
                <p className="text-[11px] leading-relaxed mt-1 text-text-muted dark:text-text-muted-dark">
                    {t('subtitle')}
                </p>
            </div>
            <nav className="flex-1 px-3 pb-2 space-y-0.5 overflow-y-auto">
                {steps.map((step, index) => {
                    const isActive = index === activeIndex;
                    const isPast = index < activeIndex;
                    return (
                        <button
                            key={step.id}
                            type="button"
                            onClick={() => onJump(index)}
                            disabled={locked && !isActive}
                            className={cn(
                                'w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                                isActive
                                    ? 'bg-surface dark:bg-white/5'
                                    : 'hover:bg-surface dark:hover:bg-surface-dark',
                            )}
                        >
                            <span
                                className={cn(
                                    'flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold transition-colors',
                                    isActive
                                        ? 'bg-text dark:bg-white text-white dark:text-black'
                                        : isPast
                                          ? 'bg-border dark:bg-border-dark text-text-muted dark:text-text-muted-dark'
                                          : 'border border-border dark:border-border-dark text-text-muted dark:text-text-muted-dark',
                                )}
                            >
                                {index + 1}
                            </span>
                            <span
                                className={cn(
                                    'min-w-0 text-sm transition-colors',
                                    isActive
                                        ? 'font-medium text-text dark:text-text-dark'
                                        : 'text-text-secondary dark:text-text-secondary-dark',
                                )}
                            >
                                {t(`steps.${step.kind}`)}
                            </span>
                        </button>
                    );
                })}
            </nav>
            <div className="px-3 py-2 mt-auto border-t border-border dark:border-border-dark">
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onClose}
                    className="w-4/5 mx-auto text-xs py-2.5 text-text-muted dark:text-text-muted-dark hover:text-text dark:hover:text-text-dark"
                >
                    {t('closeWizard')}
                </Button>
            </div>
        </aside>
    );
}

function StepBody({
    step,
    flow,
    catalog,
    pluginsById,
    connections,
    deviceAuthStatuses,
    isStatusLoading,
    quickCreate,
    kindLabel,
    runHandlers,
    connectSuggestion,
    onPluginConnected,
}: {
    step: WizardStep;
    flow: ReturnType<typeof useOnboardingFlow>;
    catalog: OnboardingCatalogResponse;
    pluginsById: Record<string, UserPlugin | undefined>;
    connections: Record<string, OAuthConnectionInfo | GitProviderConnectionInfo | null>;
    deviceAuthStatuses: Record<string, PluginDeviceAuthStatus | null>;
    isStatusLoading: boolean;
    quickCreate: (prompt: string) => Promise<QuickCreateStarted>;
    kindLabel?: string;
    runHandlers: RunHandlers;
    connectSuggestion: ConnectSuggestion | null;
    onPluginConnected: (pluginId: string) => void;
}) {
    const t = useTranslations('onboarding.setup');
    const translateCards = useCatalogCardTexts();

    switch (step.kind) {
        case 'welcome':
            return (
                <WelcomeStep
                    upcomingSteps={flow.steps
                        .filter((s) => s.kind !== 'welcome')
                        .map((s) => t(`steps.${s.kind}`))}
                    connectSuggestion={connectSuggestion}
                    onConnectNotNow={flow.goNext}
                />
            );
        case 'ai-choice':
            return (
                <ChoiceStep
                    title={t('steps.ai-choice')}
                    description={t('choices.ai.description')}
                    cards={translateCards('ai', catalog.ai)}
                    selected={flow.state.ai.choice}
                    columns={3}
                    icons={AI_ICONS}
                    onSelect={(choice) => flow.setAiChoice(choice as OnboardingAiChoice)}
                    onPlannedClick={(c) => flow.notePlannedClick('ai', c)}
                />
            );
        case 'ai-config': {
            const pluginId = flow.state.ai.choice;
            const plugin = pluginsById[pluginId] ?? null;
            return (
                <ConfigStep
                    title={t('choices.configure', { name: plugin?.name ?? pluginId })}
                    description={t('choices.ai.configDescription')}
                    plugin={plugin}
                    connection={connections[pluginId] ?? null}
                    deviceAuthStatus={deviceAuthStatuses[pluginId] ?? null}
                    isStatusLoading={isStatusLoading}
                />
            );
        }
        case 'storage-choice':
            return (
                <ChoiceStep
                    title={t('steps.storage-choice')}
                    description={t('choices.storage.description')}
                    cards={translateCards('storage', catalog.storage)}
                    selected={flow.state.storage.choice}
                    icons={STORAGE_ICONS}
                    onSelect={(choice) => flow.setStorageChoice(choice as OnboardingStorageChoice)}
                    onPlannedClick={(c) => flow.notePlannedClick('storage', c)}
                />
            );
        case 'db-choice': {
            // Driven by the PostgreSQL DB plugin: its settingsSchema renders the
            // Ever Works DB / Custom selector + (for custom) the connection
            // string, saved as the plugin's user-scoped settings — replacing the
            // bespoke `db` bucket. Falls back to the choice cards until the
            // plugin is loaded in the running API image (graceful, additive).
            const dbPlugin = pluginsById['postgres-db'] ?? null;
            if (dbPlugin) {
                return (
                    <ConfigStep
                        title={t('steps.db-choice')}
                        description={t('choices.db.configDescription')}
                        plugin={dbPlugin}
                        connection={connections['postgres-db'] ?? null}
                        isStatusLoading={isStatusLoading}
                    />
                );
            }
            return (
                <ChoiceStep
                    title={t('steps.db-choice')}
                    description={t('choices.db.description')}
                    cards={translateCards('db', catalog.db)}
                    selected={flow.state.db?.choice ?? 'ever-works-db'}
                    icons={DB_ICONS}
                    onSelect={(choice) => flow.setDbChoice(choice as OnboardingDbChoice)}
                    onPlannedClick={(c) => flow.notePlannedClick('db', c)}
                />
            );
        }
        case 'storage-config': {
            // Only `user-github` reaches here (others are auto-skipped).
            const plugin = pluginsById['github'] ?? null;
            return (
                <ConfigStep
                    title={t('choices.storage.configTitle')}
                    description={t('choices.storage.configDescription')}
                    plugin={plugin}
                    connection={connections['github'] ?? null}
                    isStatusLoading={isStatusLoading}
                />
            );
        }
        case 'deploy-choice':
            return (
                <ChoiceStep
                    title={t('steps.deploy-choice')}
                    description={t('choices.deploy.description')}
                    cards={translateCards('deploy', catalog.deploy)}
                    selected={flow.state.deploy.choice}
                    columns={3}
                    icons={DEPLOY_ICONS}
                    onSelect={(choice) => flow.setDeployChoice(choice as OnboardingDeployChoice)}
                    onPlannedClick={(c) => flow.notePlannedClick('deploy', c)}
                />
            );
        case 'desktop-choice':
            return (
                <ChoiceStep
                    title={t('choices.desktop.title')}
                    description={t('choices.desktop.description')}
                    cards={translateCards('desktop', catalog.desktop)}
                    selected={flow.state.desktop?.choice ?? 'cloud'}
                    columns={3}
                    onSelect={(choice) => flow.setDesktopChoice(choice as OnboardingDesktopChoice)}
                    onPlannedClick={(c) => flow.notePlannedClick('desktop', c)}
                />
            );
        case 'deploy-config': {
            const pluginId = flow.state.deploy.choice; // 'vercel' | 'k8s'
            const plugin = pluginsById[pluginId] ?? null;
            return (
                <ConfigStep
                    title={t('choices.configure', { name: plugin?.name ?? pluginId })}
                    description={t('choices.deploy.configDescription')}
                    plugin={plugin}
                    connection={connections[pluginId] ?? null}
                    isStatusLoading={isStatusLoading}
                />
            );
        }
        case 'profile':
            return (
                <ProfileStep
                    roles={flow.state.profile?.roles ?? []}
                    teamSize={flow.state.profile?.teamSize}
                    onToggleRole={flow.toggleRole}
                    onSelectTeamSize={flow.setTeamSize}
                />
            );
        case 'roster':
            // AW-20 — the one step that hands the user a team rather than
            // more plumbing. It owns its own primary action ("Create my
            // agents") the same way ProfileStep owns its seeding block;
            // the footer's Skip is what makes it skippable. Its "See plans"
            // leaves for the billing page, which this dialog would cover.
            return <RosterStep onLeave={() => flow.finish({ dismissed: true })} />;
        case 'communication':
            // Audit item (b) — connect in place. The connector plugin is
            // passed in so the card can render its settings panel + enable
            // action inline; when the image ships without it the step
            // degrades to the Settings → Plugins link it used to be.
            return (
                <CommunicationStep
                    slackPlugin={pluginsById[SLACK_CONNECTOR_PLUGIN_ID] ?? null}
                    slackConnection={connections[SLACK_CONNECTOR_PLUGIN_ID] ?? null}
                    isStatusLoading={isStatusLoading}
                    onConnected={onPluginConnected}
                    discordPlugin={discordPluginOf(pluginsById)}
                />
            );
        case 'plugins-catalog':
            return (
                <PluginsCatalogStep
                    cards={catalog.plugins}
                    pluginsById={pluginsById}
                    onExpand={() => flow.setPluginsReviewed(true)}
                />
            );
        case 'create-work':
            return (
                <CreateWorkStep
                    onLeave={() => flow.finish()}
                    prompt={flow.state.prompt}
                    onPromptChange={flow.setPrompt}
                    desktopChoice={flow.state.desktop?.choice}
                    kindLabel={kindLabel}
                    onQuickCreate={flow.state.prompt ? quickCreate : undefined}
                    {...runHandlers}
                />
            );
        default:
            return null;
    }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function isConfigKind(kind: WizardStep['kind']): boolean {
    return kind === 'ai-config' || kind === 'storage-config' || kind === 'deploy-config';
}

// EW-617 G8: read `corrId=…` from the URL hash fragment at mount. The
// landing page (G1) hands off via fragment so nothing reaches server access
// logs. Bad input returns `null`.
function readHashParam(hash: string, key: string): string | null {
    if (!hash) return null;
    const raw = hash.startsWith('#') ? hash.slice(1) : hash;
    try {
        const params = new URLSearchParams(raw);
        return params.get(key);
    } catch {
        return null;
    }
}

// EW-617 G4: derive a DNS-safe slug from the user's prompt.
// The slug column has the same `^[a-z0-9]+(?:-[a-z0-9]+)*$` constraint
// as `CreateWorkDto.slug`, so we strip everything else and bound the
// length. Adds a short timestamp suffix so two users typing the same
// prompt don't collide.
// (`quickCreateSlugFromPrompt` — cut without a trailing hyphen, so a space at
// the cut can no longer produce `--`, which the API refuses.)
function slugifyPrompt(prompt: string): string {
    return quickCreateSlugFromPrompt(prompt);
}

// Pull the first ~80 chars of the prompt as a display name. Title-cased
// so it looks like a name in the dashboard list.
function deriveNameFromPrompt(prompt: string): string {
    const head = prompt.slice(0, 80).trim();
    return head.charAt(0).toUpperCase() + head.slice(1);
}

function pluginIdForStep(
    step: WizardStep,
    state: ReturnType<typeof useOnboardingFlow>['state'],
): string | undefined {
    if (step.kind === 'ai-config') return state.ai.choice;
    if (step.kind === 'storage-config') return 'github';
    if (step.kind === 'deploy-config') return state.deploy.choice;
    return undefined;
}
