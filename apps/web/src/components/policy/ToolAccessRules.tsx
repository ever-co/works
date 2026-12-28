'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import type { ScopeToolAccessPayload } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    isToolRule,
    rulesByName,
    rulesByNameAbove,
    type ToolAccessChange,
} from '@/lib/tool-access';

interface Props {
    access: ScopeToolAccessPayload;
    isBusy: boolean;
    onChange: (change: ToolAccessChange) => Promise<boolean>;
    testIdPrefix: string;
}

/** A tool of a connected MCP server is named `mcp__<server>__<tool>`. */
const RULE_EXAMPLE = 'mcp__crm__*';

/** Blocks tools the list cannot show: those of MCP servers, and whole families by their first letters. */
export function ToolAccessRules({ access, isBusy, onChange, testIdPrefix }: Props) {
    const t = useTranslations('dashboard.toolAccessCard.rules');
    const tAbove = useTranslations('dashboard.toolAccessCard.blockedAbove');
    const [text, setText] = useState('');
    const [isInvalid, setIsInvalid] = useState(false);
    const rules = rulesByName(access);
    const rulesAbove = rulesByNameAbove(access);
    const allowed = access.grantRow?.allow ?? null;

    const add = async (event: FormEvent) => {
        event.preventDefault();
        const isRule = isToolRule(text);
        setIsInvalid(!isRule);
        if (!isRule) return;
        const isSaved = await onChange({ kind: 'add-rule', rule: text });
        if (isSaved) setText('');
    };

    return (
        <div className="space-y-2">
            <div>
                <h4 className="text-xs font-medium text-text dark:text-text-dark">{t('title')}</h4>
                <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('hint')}</p>
            </div>

            {allowed && (
                <p className="text-xs text-warning" data-testid={`${testIdPrefix}-allow-list`}>
                    {allowed.length === 0 && t('allowsNothing')}
                    {allowed.length > 0 && t('allowsOnly', { rules: allowed.join(', ') })}
                </p>
            )}

            {rulesAbove.length > 0 && (
                <ul className="flex flex-wrap gap-2" data-testid={`${testIdPrefix}-rules-above`}>
                    {rulesAbove.map(({ rule, level }) => (
                        <li
                            key={`${level}-${rule}`}
                            className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded-xl bg-danger/10 px-2.5 py-1 text-[11px] text-danger"
                        >
                            <span dir="ltr" className="break-all font-mono">
                                {rule}
                            </span>
                            <span>{tAbove(level)}</span>
                        </li>
                    ))}
                </ul>
            )}

            {rules.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                    {rules.map((rule) => (
                        <li
                            key={rule}
                            className="inline-flex max-w-full items-center gap-1 rounded-full bg-danger/10 py-0.5 ps-2.5 pe-1 text-[11px] text-danger"
                        >
                            <span dir="ltr" className="break-all font-mono">
                                {rule}
                            </span>
                            <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void onChange({ kind: 'remove-rule', rule })}
                                aria-label={t('remove', { rule })}
                                className="shrink-0 rounded-full p-1 hover:bg-danger/20 disabled:opacity-50"
                                data-testid={`${testIdPrefix}-remove-rule-${rule}`}
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            <form onSubmit={add} className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    <Input
                        value={text}
                        onChange={(event) => {
                            setText(event.target.value);
                            setIsInvalid(false);
                        }}
                        placeholder={RULE_EXAMPLE}
                        aria-label={t('inputLabel')}
                        error={isInvalid ? t('invalid') : undefined}
                        maxLength={121}
                        autoComplete="off"
                        spellCheck={false}
                        dir="ltr"
                        data-testid={`${testIdPrefix}-rule`}
                    />
                </div>
                <Button
                    type="submit"
                    disabled={isBusy || text.trim() === ''}
                    data-testid={`${testIdPrefix}-add-rule`}
                >
                    {t('block')}
                </Button>
            </form>
        </div>
    );
}
