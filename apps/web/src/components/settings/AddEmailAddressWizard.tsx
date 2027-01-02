'use client';

import { useRef, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    createEmailAddressAction,
    sendEmailAddressVerificationAction,
} from '@/app/actions/email-addresses';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import type { EmailAddress, EmailAddressDirection } from '@/lib/api/email-addresses';
import { EMAIL_PROVIDERS, providersFor, receivingProviderNames } from './email-providers';

/**
 * EW-650 spec §2.1 / EW-P4-3 — the add-address wizard that replaces the old
 * `alert()` placeholder:
 *   1. direction (outbound / inbound / both)
 *   2. provider, filtered by what the provider can do
 *   3. address + provider settings (and the webhook to register for inbound)
 *   4. confirmation: outbound mail needs the address verified before
 *      anything is sent from it, so the wizard sends the confirmation email.
 */

const DIRECTIONS: ReadonlyArray<EmailAddressDirection> = ['outbound', 'inbound', 'both'];

/** The confirmation email is sent in English, so the wizard names its button as the email shows it. */
const EMAIL_CONFIRM_BUTTON = 'Confirm this address';

function receivingNoteKey(direction: EmailAddressDirection) {
    if (direction === 'both') return 'receivingNote.both';
    return 'receivingNote.inbound';
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Props {
    open: boolean;
    onClose: () => void;
    onCreated: (address: EmailAddress) => void;
    /** Public API origin, for the inbound webhook URL shown in step 3. */
    apiOrigin: string;
}

type Step = 1 | 2 | 3 | 4;

export function AddEmailAddressWizard({ open, onClose, onCreated, apiOrigin }: Props) {
    const t = useTranslations('notifications-v2.emails.wizard');
    const locale = useLocale();
    const tEmails = useTranslations('notifications-v2.emails');
    const answerOf = useAnswerOf();
    const [isPending, startTransition] = useTransition();
    const [step, setStep] = useState<Step>(1);
    const [direction, setDirection] = useState<EmailAddressDirection>('outbound');
    const [pluginId, setPluginId] = useState('');
    const [address, setAddress] = useState('');
    const [fromName, setFromName] = useState('');
    const [defaultForReplies, setDefaultForReplies] = useState(false);
    const [created, setCreated] = useState<EmailAddress | null>(null);
    const [confirmationSent, setConfirmationSent] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Bumped on every close: a request that was still running when the wizard
    // closed must not write its result into the next, fresh wizard.
    const session = useRef(0);

    const providers = providersFor(direction);
    const provider = EMAIL_PROVIDERS.find((p) => p.id === pluginId);
    const receives = direction !== 'outbound';
    const sends = direction !== 'inbound';
    const webhookUrl = `${apiOrigin.replace(/\/+$/, '')}/api/email/inbound/${pluginId}`;
    const awaitingConfirmation = sends && !confirmationSent;
    let addLabel = tEmails('addAddress');
    if (isPending) addLabel = t('adding');
    let sendLabel = t('sendConfirmation');
    if (isPending) sendLabel = t('sending');
    let closeLabel = t('done');
    if (awaitingConfirmation) closeLabel = t('later');

    const confirmationNote = (createdAddress: string) => {
        if (!sends) return t('receivingOnly');
        if (confirmationSent) {
            return t('confirmationSent', { address: createdAddress, action: EMAIL_CONFIRM_BUTTON });
        }
        return t('beforeConfirm');
    };

    const reset = () => {
        setStep(1);
        setDirection('outbound');
        setPluginId('');
        setAddress('');
        setFromName('');
        setDefaultForReplies(false);
        setCreated(null);
        setConfirmationSent(false);
        setError(null);
    };

    const close = () => {
        session.current += 1;
        reset();
        onClose();
    };

    const create = () => {
        setError(null);
        const trimmed = address.trim();
        if (!EMAIL_SHAPE.test(trimmed)) {
            setError(t('invalidAddress'));
            return;
        }
        const started = session.current;
        startTransition(async () => {
            const providerSettings: Record<string, unknown> = {};
            if (sends && fromName.trim()) providerSettings.fromName = fromName.trim();
            const result = await answerOf(
                createEmailAddressAction({
                    address: trimmed,
                    direction,
                    pluginId,
                    providerSettings,
                    defaultForReplies: sends ? defaultForReplies : false,
                }),
            );
            if (result.success) {
                // The address exists whether or not the wizard is still open.
                onCreated(result.data);
            }
            if (started !== session.current) return; // closed meanwhile
            if (!result.success) {
                setError(result.error);
                return;
            }
            setCreated(result.data);
            setStep(4);
        });
    };

    const sendConfirmation = () => {
        if (!created) return;
        setError(null);
        const started = session.current;
        const target = created;
        startTransition(async () => {
            const result = await answerOf(sendEmailAddressVerificationAction(target.id), {
                canRepeat: true,
            });
            if (result.success) {
                toast.success(tEmails('toasts.confirmationSent', { address: target.address }));
            }
            if (started !== session.current) return; // closed meanwhile
            if (!result.success) {
                setError(result.error);
                return;
            }
            setConfirmationSent(true);
        });
    };

    return (
        <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
            <DialogContent>
                <DialogClose onClose={close} />
                <DialogHeader>
                    <DialogTitle className="text-lg font-semibold">{t('title')}</DialogTitle>
                    <DialogDescription>{t('step', { step })}</DialogDescription>
                </DialogHeader>

                <div className="space-y-4" data-testid="add-email-address-wizard">
                    {step === 1 && (
                        <fieldset className="space-y-2">
                            <legend className="text-sm font-medium">
                                {t('directionQuestion')}
                            </legend>
                            {DIRECTIONS.map((value) => (
                                <label
                                    key={value}
                                    className="flex cursor-pointer items-start gap-3 rounded-md border p-3"
                                >
                                    <input
                                        type="radio"
                                        name="email-direction"
                                        value={value}
                                        checked={direction === value}
                                        onChange={() => {
                                            setDirection(value);
                                            setPluginId('');
                                        }}
                                        className="mt-1"
                                    />
                                    <span>
                                        <span className="block text-sm font-medium">
                                            {t(`directions.${value}.label`)}
                                        </span>
                                        <span className="block text-xs text-muted-foreground">
                                            {t(`directions.${value}.hint`)}
                                        </span>
                                    </span>
                                </label>
                            ))}
                        </fieldset>
                    )}

                    {step === 2 && (
                        <fieldset className="space-y-2">
                            <legend className="text-sm font-medium">{t('providerQuestion')}</legend>
                            {providers.map((p) => (
                                <label
                                    key={p.id}
                                    className="flex cursor-pointer items-center gap-3 rounded-md border p-3"
                                >
                                    <input
                                        type="radio"
                                        name="email-provider"
                                        value={p.id}
                                        checked={pluginId === p.id}
                                        onChange={() => setPluginId(p.id)}
                                    />
                                    <span className="text-sm">{p.name}</span>
                                </label>
                            ))}
                            {receives && (
                                <p className="text-xs text-muted-foreground">
                                    {t(receivingNoteKey(direction), {
                                        providers: receivingProviderNames(direction, locale),
                                    })}
                                </p>
                            )}
                        </fieldset>
                    )}

                    {step === 3 && (
                        <div className="space-y-3">
                            <label className="block space-y-1">
                                <span className="text-sm font-medium">{t('address')}</span>
                                <Input
                                    type="email"
                                    value={address}
                                    onChange={(e) => setAddress(e.target.value)}
                                    placeholder={t('addressPlaceholder')}
                                    autoFocus
                                />
                            </label>
                            {sends && (
                                <>
                                    <label className="block space-y-1">
                                        <span className="text-sm font-medium">
                                            {t('senderName')}
                                        </span>
                                        <Input
                                            value={fromName}
                                            onChange={(e) => setFromName(e.target.value)}
                                            placeholder={t('senderNamePlaceholder')}
                                            maxLength={120}
                                        />
                                    </label>
                                    <label className="flex items-center gap-2 text-sm">
                                        <Checkbox
                                            checked={defaultForReplies}
                                            onChange={(e) => setDefaultForReplies(e.target.checked)}
                                        />
                                        {t('defaultForReplies')}
                                    </label>
                                </>
                            )}
                            {receives && provider && (
                                <div className="space-y-1 rounded-md border bg-muted/40 p-3 text-xs">
                                    <p className="font-medium">
                                        {t('webhookTitle', { provider: provider.name })}
                                    </p>
                                    <code className="block break-all">{webhookUrl}</code>
                                    {provider.inboundSecret && (
                                        <p>{t(`inboundSecret.${provider.inboundSecret}`)}</p>
                                    )}
                                    <p>{t('webhookSecretRequired')}</p>
                                </div>
                            )}
                        </div>
                    )}

                    {step === 4 && created && (
                        <div className="space-y-3 text-sm">
                            <p>
                                {t.rich('added', {
                                    address: created.address,
                                    strong: (chunks) => <strong>{chunks}</strong>,
                                })}
                            </p>
                            <p>{confirmationNote(created.address)}</p>
                        </div>
                    )}

                    {error && (
                        <p role="alert" className="text-sm text-red-600">
                            {error}
                        </p>
                    )}
                </div>

                <DialogFooter>
                    {step > 1 && step < 4 && (
                        <Button
                            variant="secondary"
                            onClick={() => setStep((step - 1) as Step)}
                            disabled={isPending}
                        >
                            {t('back')}
                        </Button>
                    )}
                    {step === 1 && <Button onClick={() => setStep(2)}>{t('next')}</Button>}
                    {step === 2 && (
                        <Button onClick={() => setStep(3)} disabled={!pluginId}>
                            {t('next')}
                        </Button>
                    )}
                    {step === 3 && (
                        <Button onClick={create} disabled={isPending || !address.trim()}>
                            {addLabel}
                        </Button>
                    )}
                    {step === 4 && sends && !confirmationSent && (
                        <Button onClick={sendConfirmation} disabled={isPending}>
                            {sendLabel}
                        </Button>
                    )}
                    {step === 4 && (
                        <Button
                            variant={sends && !confirmationSent ? 'secondary' : 'primary'}
                            onClick={close}
                        >
                            {closeLabel}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
