import { useCallback, useEffect, useState } from 'react';
import { loadPackableSkills, type PackableSkill } from '@/lib/api/skill-package-client';

export type PackableSkillsState =
    { status: 'loading' } | { status: 'failed' } | { status: 'ready'; skills: PackableSkill[] };

export function usePackableSkills() {
    const [state, setState] = useState<PackableSkillsState>({ status: 'loading' });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let active = true;
        const settle = (next: PackableSkillsState) => {
            if (active) setState(next);
        };
        loadPackableSkills().then(
            (skills) => settle({ status: 'ready', skills }),
            () => settle({ status: 'failed' }),
        );
        return () => {
            active = false;
        };
    }, [attempt]);

    const retry = useCallback(() => {
        setState({ status: 'loading' });
        setAttempt((count) => count + 1);
    }, []);

    return { state, retry };
}
