import { useState } from 'react';
import type { WorkAgentGuardrails, WorkAgentPreferences } from '@/lib/api/work-agent';
import { useOutsideValue } from './use-outside-value';

type OwnKey = Exclude<keyof WorkAgentPreferences, 'guardrails'>;

/** The stored preferences, with the changes on top that the person has not saved yet. */
export function useEditedPreferences(preferences: WorkAgentPreferences) {
    const [stored, setStored] = useState(preferences);
    const [changes, setChanges] = useState<Partial<WorkAgentPreferences>>({});
    const [guardrailChanges, setGuardrailChanges] = useState<Partial<WorkAgentGuardrails>>({});
    useOutsideValue(preferences, setStored);

    const guardrails = { ...stored.guardrails, ...guardrailChanges };
    const edited: WorkAgentPreferences = { ...stored, ...changes, guardrails };

    const updatePreference = <Key extends OwnKey>(key: Key, value: WorkAgentPreferences[Key]) =>
        setChanges((current) => ({ ...current, [key]: value }));

    const updateGuardrail = (key: keyof WorkAgentGuardrails, value: number | boolean) =>
        setGuardrailChanges((current) => ({ ...current, [key]: value }));

    const forgetChanges = () => {
        setChanges({});
        setGuardrailChanges({});
    };

    return { edited, setStored, updatePreference, updateGuardrail, forgetChanges };
}
