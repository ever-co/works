'use client';

import { useMemo, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { minutesUntil } from '@/lib/agent-email-policy';
import {
    answersElsewhereOf,
    EMPTY_MAIL,
    mailAddressOf,
    quotedTextOf,
    replyFields,
    type AnsweredMail,
    type MailFields,
} from '@/lib/agent-mail-reply';
import type { AgentMailSender } from '@/lib/api/email-addresses';
import {
    sendAgentEmailAction,
    type ComposeActionResult,
} from '@/app/[locale]/(dashboard)/agents/[id]/inbox/compose/actions';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { useMessageInView } from '@/lib/hooks/use-message-in-view';
import { mailDraftKey, useMailDraft } from '@/lib/hooks/use-mail-draft';
import { useMounted } from '@/lib/hooks/use-mounted';
import { isLostAnswer } from '@/lib/lost-answer';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { TextArrow } from '@/components/ui/text-arrow';
import { Link } from '@/i18n/navigation';
import { AnswersElsewhereNote } from './AnswersElsewhereNote';
import { ComposerDraftNote } from './ComposerDraftNote';
import { ComposerSender } from './ComposerSender';

interface Props {
    agentId: string;
    /** The address the email leaves from. `null`: the Agent has none. Left out: not known. */
    sender?: AgentMailSender | null;
    /** Every address of the Agent it can leave from, `sender` included. */
    senderChoices?: AgentMailSender[];
    /** The email that is answered. Left out: this is a new email. */
    answered?: AnsweredMail;
}

interface FormProps extends Props {
    /** What the form holds before anything is typed. */
    start: MailFields;
}

/**
 * EW-680 / T32 — Inbox composer (v1: rich-text-free, plain subject/to/
 * cc/body). Submits via the sendAgentEmailAction server action. The
 * React-Email template picker is a v2 follow-up.
 */
export function Composer(props: Props) {
    const { answered } = props;
    if (answered) return <ReplyComposer {...props} answered={answered} />;
    return <ComposerForm {...props} start={EMPTY_MAIL} />;
}

/**
 * The reply to one email: the recipient, the subject and the quote are filled
 * in and can be changed. The original is only ever plain text here.
 */
function ReplyComposer({ answered, ...props }: Props & { answered: AnsweredMail }) {
    const t = useTranslations('dashboard.agentsPage.agentInbox');
    const dateTimeText = useDateTimeText();
    const mounted = useMounted();
    // The server knows neither the time zone of the person nor how to read an HTML email.
    const quotedText = useMemo(() => {
        if (!mounted) return '';
        return quotedTextOf(answered);
    }, [answered, mounted]);
    const introduction = t('reply.introduction', {
        date: dateTimeText(answered.when),
        sender: mailAddressOf(answered.from) ?? answered.from,
    });
    const start = replyFields(answered, introduction, quotedText);
    return <ComposerForm {...props} answered={answered} start={start} />;
}

function ComposerForm({ agentId, sender, senderChoices = [], answered, start }: FormProps) {
    const t = useTranslations('dashboard.agentsPage.email');
    const tInbox = useTranslations('dashboard.agentsPage.agentInbox');
    const draft = useMailDraft(mailDraftKey(agentId, answered?.id), start);
    const { to, cc, subject, bodyText } = draft.fields;
    const [pickedId, setPickedId] = useState<string | null>(null);
    const picked = senderChoices.find(({ id }) => id === pickedId) ?? sender;
    const answers = answered ? answersElsewhereOf(answered) : null;
    // Once the person has written another recipient, the asked address is no longer where it goes.
    const isAnsweredAsAsked = answers !== null && to === start.to;
    const [result, setResult] = useState<ComposeActionResult | null>(null);
    const resultRef = useMessageInView<HTMLDivElement>(result);
    const answerOf = useAnswerOf();
    const [isPending, startTransition] = useTransition();

    const onSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        startTransition(async () => {
            const res = await answerOf(
                sendAgentEmailAction(agentId, {
                    to,
                    cc,
                    subject,
                    bodyText,
                    fromAddressId: picked?.id,
                    inReplyToMessageId: answered?.id,
                }),
            );
            if (isLostAnswer(res)) {
                setResult({ ok: false, error: res.error });
                return;
            }
            setResult(res);
            if (res.ok) draft.startOver();
        });
    };

    const header = (
        <header className="flex items-center justify-between gap-4">
            <h1 className="text-2xl font-semibold">
                {answered && tInbox('reply.title')}
                {!answered && tInbox('compose')}
            </h1>
            {answered && (
                <Link
                    href={`/agents/${agentId}/inbox/${answered.id}`}
                    className="text-sm text-muted-foreground"
                >
                    <TextArrow to="back" /> {tInbox('reply.back')}
                </Link>
            )}
            {!answered && (
                <Link href={`/agents/${agentId}/inbox`} className="text-sm text-muted-foreground">
                    <TextArrow to="back" /> {tInbox('back')}
                </Link>
            )}
        </header>
    );

    const sentNotice = result?.ok ? (
        <div
            ref={resultRef}
            role="status"
            className="scroll-mt-20 rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-800 dark:border-green-500/25 dark:bg-green-500/10 dark:text-green-300"
        >
            {tInbox('sent', { id: result.providerMessageId ?? '—' })}
        </div>
    ) : null;

    const isReplySent = Boolean(answered && result?.ok);
    if (isReplySent) {
        return (
            <div className="space-y-4">
                {header}
                {sentNotice}
            </div>
        );
    }

    return (
        <form onSubmit={onSubmit} className="space-y-4">
            {header}
            {sentNotice}
            {result && !result.ok ? (
                <div
                    ref={resultRef}
                    className="scroll-mt-20 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300"
                >
                    {result.error}
                    {/* AW-05 — say which send limit refused the message and when it frees up. */}
                    {result.refusal?.kind === 'sendLimit' ? (
                        <p className="mt-1" data-testid="composer-send-limit">
                            {result.refusal.limitKind === 'recipientsPerMessage'
                                ? t('drafts.sendLimitRecipients', {
                                      used: result.refusal.used,
                                      cap: result.refusal.cap,
                                  })
                                : t('drafts.sendLimit', {
                                      used: result.refusal.used,
                                      cap: result.refusal.cap,
                                      limit: t(`policy.windows.${result.refusal.limitKind}`),
                                      minutes: minutesUntil(result.refusal.retryAfterSeconds),
                                  })}
                        </p>
                    ) : null}
                </div>
            ) : null}

            <ComposerSender
                agentId={agentId}
                sender={picked}
                choices={senderChoices}
                onPick={setPickedId}
            />

            <div className="space-y-1">
                <label htmlFor="to" className="text-sm font-medium">
                    {tInbox('to')}
                </label>
                <input
                    id="to"
                    value={to}
                    onChange={(e) => draft.change({ to: e.target.value })}
                    placeholder={tInbox('recipientsExample')}
                    className="w-full rounded-md border px-3 py-2 text-sm"
                />
                {isAnsweredAsAsked && <AnswersElsewhereNote answers={answers} />}
            </div>

            <div className="space-y-1">
                <label htmlFor="cc" className="text-sm font-medium">
                    {tInbox('cc')}{' '}
                    <span className="text-muted-foreground">{tInbox('optional')}</span>
                </label>
                <input
                    id="cc"
                    value={cc}
                    onChange={(e) => draft.change({ cc: e.target.value })}
                    className="w-full rounded-md border px-3 py-2 text-sm"
                />
            </div>

            <div className="space-y-1">
                <label htmlFor="subject" className="text-sm font-medium">
                    {tInbox('subject')}
                </label>
                <input
                    id="subject"
                    value={subject}
                    onChange={(e) => draft.change({ subject: e.target.value })}
                    className="w-full rounded-md border px-3 py-2 text-sm"
                />
            </div>

            <div className="space-y-1">
                <label htmlFor="body" className="text-sm font-medium">
                    {tInbox('message')}
                </label>
                <textarea
                    id="body"
                    value={bodyText}
                    onChange={(e) => draft.change({ bodyText: e.target.value })}
                    rows={12}
                    className="w-full rounded-md border px-3 py-2 text-sm"
                />
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <button
                    type="submit"
                    disabled={isPending}
                    className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                >
                    {isPending ? tInbox('sending') : tInbox('send')}
                </button>
                {draft.hasOwnText && !isPending && (
                    <ComposerDraftNote isKept={draft.isKept} onDiscard={draft.startOver} />
                )}
            </div>
        </form>
    );
}
