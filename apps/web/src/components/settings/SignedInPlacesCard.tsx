'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Monitor, MonitorSmartphone, Smartphone, Tablet, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { signOutOnePlace, signOutOtherPlaces } from '@/app/actions/account-sessions';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from '@/components/ui/dialog';
import { SHORT_DATE, useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import { useRouter } from '@/i18n/navigation';
import type { AccountSession, AccountSessionList } from '@/lib/api/account-sessions';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

export interface SignedInPlacesCardProps {
    /** `GET /auth/sessions`, or `null` when it could not be read. */
    sessions: AccountSessionList | null;
}

const OTHER_PLACES = 'others';

/** One session to sign out, or all but this one. */
type SignOutTarget = AccountSession | typeof OTHER_PLACES;

function iconFor(system: string | null): LucideIcon {
    if (system === 'iPhone' || system === 'Android') return Smartphone;
    if (system === 'iPad') return Tablet;
    return Monitor;
}

function usePlaceName() {
    const t = useTranslations('dashboard.settings.security.signedInPlaces');

    return ({ browser, system }: AccountSession): string => {
        if (browser && system) return t('browserOnSystem', { browser, system });
        return browser ?? system ?? t('unknownPlace');
    };
}

/** Settings → Security: where the person is signed in, and how to sign out there. */
export function SignedInPlacesCard({ sessions }: SignedInPlacesCardProps) {
    const t = useTranslations('dashboard.settings.security.signedInPlaces');
    const answerOf = useAnswerOf();
    const placeName = usePlaceName();
    const router = useRouter();
    const headingId = useId();

    const [isReloading, startReload] = useTransition();
    const [isSigningOut, startSignOut] = useTransition();
    // Kept while the question fades out, so its text does not vanish before it.
    const [target, setTarget] = useState<SignOutTarget | null>(null);
    const [isAsking, setIsAsking] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Signed out just now. They leave the list at once, not with the page that comes later.
    const [endedIds, setEndedIds] = useState<ReadonlySet<string>>(() => new Set());

    const listed = sessions?.items ?? [];
    const places = listed.filter((session) => !endedIds.has(session.id));
    const otherPlaces = places.filter((session) => !session.current);
    const endedCount = listed.length - places.length;
    const total = (sessions?.total ?? 0) - endedCount;
    const isCut = total > places.length;

    const reload = () => {
        startReload(() => router.refresh());
    };

    const ask = (next: SignOutTarget) => {
        setTarget(next);
        setError(null);
        setIsAsking(true);
    };

    const close = () => {
        if (isSigningOut) return;
        setIsAsking(false);
    };

    const signOutOthers = async () => {
        const result = await answerOf(signOutOtherPlaces(), { canRepeat: true });
        if (!result.success) {
            setError(result.error);
            return;
        }
        setEndedIds((previous) => new Set([...previous, ...otherPlaces.map(({ id }) => id)]));
        setIsAsking(false);
        toast.success(t('signedOutOthers'));
        router.refresh();
    };

    const signOutOne = async (id: string) => {
        const result = await answerOf(signOutOnePlace(id), { canRepeat: true });
        if (!result.success) {
            setError(result.error);
            return;
        }
        setEndedIds((previous) => new Set(previous).add(id));
        setIsAsking(false);
        toast.success(t('signedOutOne'));
        router.refresh();
    };

    const confirm = () => {
        if (!target) return;
        setError(null);
        startSignOut(async () => {
            if (target === OTHER_PLACES) {
                await signOutOthers();
                return;
            }
            await signOutOne(target.id);
        });
    };

    return (
        <section
            aria-labelledby={headingId}
            className="space-y-4"
            data-testid="signed-in-places-card"
        >
            <div className="flex items-center gap-2">
                <MonitorSmartphone
                    className="w-5 h-5 text-text-muted dark:text-text-muted-dark"
                    aria-hidden="true"
                />
                <h3 id={headingId} className="text-lg font-medium text-text dark:text-text-dark">
                    {t('title')}
                </h3>
            </div>

            <div className="space-y-4 ps-7">
                <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('subtitle')}</p>

                {sessions === null ? (
                    <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/20 bg-danger/10 px-4 py-3"
                    >
                        <p className="text-sm text-danger">{t('loadFailed')}</p>
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={reload}
                            loading={isReloading}
                        >
                            {t('tryAgain')}
                        </Button>
                    </div>
                ) : (
                    <ul className="space-y-3">
                        {places.map((session) => (
                            <SignedInPlace
                                key={session.id}
                                session={session}
                                name={placeName(session)}
                                onSignOut={() => ask(session)}
                            />
                        ))}
                    </ul>
                )}

                {isCut ? (
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">
                        {t('notAllListed', { shown: places.length, total })}
                    </p>
                ) : null}

                {sessions !== null && otherPlaces.length === 0 ? (
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">
                        {t('onlyHere')}
                    </p>
                ) : null}

                {otherPlaces.length > 0 ? (
                    <div className="flex justify-end">
                        <Button
                            type="button"
                            variant="secondary"
                            className="text-sm"
                            onClick={() => ask(OTHER_PLACES)}
                        >
                            {t('signOutOthers')}
                        </Button>
                    </div>
                ) : null}
            </div>

            <Dialog
                open={isAsking}
                onOpenChange={(next) => {
                    if (!next) close();
                }}
            >
                <DialogContent className="max-w-md">
                    <SignOutQuestion
                        target={target}
                        placeName={placeName}
                        error={error}
                        isSigningOut={isSigningOut}
                        onCancel={close}
                        onConfirm={confirm}
                    />
                </DialogContent>
            </Dialog>
        </section>
    );
}

function SignedInPlace({
    session,
    name,
    onSignOut,
}: {
    session: AccountSession;
    name: string;
    onSignOut: () => void;
}) {
    const t = useTranslations('dashboard.settings.security.signedInPlaces');
    const dateText = useDateTimeText();
    const relativeTimeText = useRelativeTimeText();
    const nameId = useId();
    const Icon = iconFor(session.system);

    const signedInOn = dateText(session.signedInAt, SHORT_DATE);
    const lastUsedAgo = relativeTimeText(session.lastUsedAt);
    // Both are empty until the browser has told its time zone. The lines keep their height.
    const isTimeKnown = signedInOn !== '' && lastUsedAgo !== '';

    return (
        <li
            data-testid="signed-in-place"
            className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border dark:border-border-dark p-4"
        >
            <div className="min-w-0 flex-1 basis-60 space-y-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-text dark:text-text-dark">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span id={nameId}>{name}</span>
                    {session.current ? (
                        <span className="rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                            {t('thisDevice')}
                        </span>
                    ) : null}
                </p>
                <p className="min-h-4 text-xs text-text-muted dark:text-text-muted-dark">
                    {isTimeKnown ? t('signedInOn', { date: signedInOn }) : null}
                </p>
                {session.current ? null : (
                    <p className="min-h-4 text-xs text-text-muted dark:text-text-muted-dark">
                        {isTimeKnown ? t('lastUsed', { ago: lastUsedAgo }) : null}
                    </p>
                )}
            </div>
            {session.current ? null : (
                <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-describedby={nameId}
                    onClick={onSignOut}
                >
                    {t('signOut')}
                </Button>
            )}
        </li>
    );
}

function SignOutQuestion({
    target,
    placeName,
    error,
    isSigningOut,
    onCancel,
    onConfirm,
}: {
    target: SignOutTarget | null;
    placeName: (session: AccountSession) => string;
    error: string | null;
    isSigningOut: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    const t = useTranslations('dashboard.settings.security.signedInPlaces');

    if (target === null) return null;

    const isAboutOthers = target === OTHER_PLACES;
    const place = target === OTHER_PLACES ? '' : placeName(target);

    return (
        <>
            <DialogTitle className="text-lg font-semibold text-text dark:text-text-dark">
                {isAboutOthers ? t('confirmOthersTitle') : t('confirmOneTitle', { place })}
            </DialogTitle>
            <DialogDescription>
                {isAboutOthers ? t('confirmOthersBody') : t('confirmOneBody', { place })}
            </DialogDescription>

            {error ? (
                <p
                    role="alert"
                    className="mt-4 rounded-lg border border-danger/20 bg-danger/10 px-4 py-3 text-sm text-danger"
                >
                    {error}
                </p>
            ) : null}

            <DialogFooter>
                <Button type="button" variant="ghost" onClick={onCancel} disabled={isSigningOut}>
                    {t('cancel')}
                </Button>
                <Button type="button" variant="danger" onClick={onConfirm} loading={isSigningOut}>
                    {isAboutOthers ? t('signOutOthers') : t('signOut')}
                </Button>
            </DialogFooter>
        </>
    );
}
