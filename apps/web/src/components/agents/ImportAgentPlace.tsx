'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { listAgentPlacesAction } from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import type { AgentPlace, AgentPlaceScope } from '@/lib/agent-places';
import type { AgentScope } from '@/lib/api/agents';
import { AGENT_SCOPE_KEY } from './agent-card.shared';

const SCOPES: readonly AgentScope[] = ['tenant', 'mission', 'idea', 'work'];
const LABEL_CLASSES = 'mb-1 block text-xs text-text-secondary dark:text-text-secondary-dark';
const NOTE_CLASSES = 'text-xs text-text-muted dark:text-text-muted-dark';

export interface ImportAgentPlaceProps {
    scope: AgentScope;
    placeId: string;
    disabled: boolean;
    onScopeChange: (scope: AgentScope) => void;
    onPlaceChange: (placeId: string) => void;
}

/** Where an imported Agent goes: the whole workspace, or one Mission, Idea or Work. */
export function ImportAgentPlace({
    scope,
    placeId,
    disabled,
    onScopeChange,
    onPlaceChange,
}: ImportAgentPlaceProps) {
    const t = useTranslations('dashboard.agentsPage.transfer');
    const tCard = useTranslations('dashboard.agentsPage.card');
    const scopeId = useId();

    const changeScope = (value: string) => {
        const next = SCOPES.find((entry) => entry === value);
        if (next) onScopeChange(next);
    };

    return (
        <div className="space-y-3">
            <div>
                <label htmlFor={scopeId} className={LABEL_CLASSES}>
                    {t('placeLabel')}
                </label>
                <Select
                    id={scopeId}
                    value={scope}
                    onValueChange={changeScope}
                    disabled={disabled}
                    size="sm"
                    aria-label={t('placeLabel')}
                    data-testid="agent-import-scope"
                >
                    {SCOPES.map((entry) => (
                        <option key={entry} value={entry}>
                            {tCard(AGENT_SCOPE_KEY[entry])}
                        </option>
                    ))}
                </Select>
            </div>
            {scope !== 'tenant' && (
                <PlaceOfScope
                    key={scope}
                    scope={scope}
                    placeId={placeId}
                    disabled={disabled}
                    onChange={onPlaceChange}
                />
            )}
        </div>
    );
}

type PlacesState = 'loading' | 'failed' | AgentPlace[];

function PlaceOfScope({
    scope,
    placeId,
    disabled,
    onChange,
}: {
    scope: AgentPlaceScope;
    placeId: string;
    disabled: boolean;
    onChange: (placeId: string) => void;
}) {
    const t = useTranslations('dashboard.agentsPage.transfer');
    const [places, setPlaces] = useState<PlacesState>('loading');
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let isCurrent = true;
        void listAgentPlacesAction(scope)
            .catch(() => null)
            .then((next) => {
                if (isCurrent) setPlaces(next ?? 'failed');
            });
        return () => {
            isCurrent = false;
        };
    }, [scope, attempt]);

    const readAgain = () => {
        setPlaces('loading');
        setAttempt((before) => before + 1);
    };

    if (places === 'loading') {
        return (
            <p role="status" className={NOTE_CLASSES}>
                {t('placesLoading')}
            </p>
        );
    }
    if (places === 'failed') {
        return (
            <div role="alert" className="flex flex-wrap items-center gap-3">
                <p className="text-xs text-danger">{t('placesFailed')}</p>
                <Button variant="secondary" size="sm" onClick={readAgain}>
                    {t('tryAgain')}
                </Button>
            </div>
        );
    }
    if (places.length === 0) return <p className={NOTE_CLASSES}>{t('placesEmpty')}</p>;

    return (
        <Select
            value={placeId}
            onValueChange={onChange}
            disabled={disabled}
            size="sm"
            placeholder={t('choosePlace')}
            aria-label={t('choosePlace')}
            data-testid="agent-import-place"
        >
            {places.map((place) => (
                <option key={place.id} value={place.id}>
                    {place.label}
                </option>
            ))}
        </Select>
    );
}
