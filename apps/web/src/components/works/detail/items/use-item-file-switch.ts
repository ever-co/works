import { useCallback, useEffect, useState } from 'react';

/** `unknown`: the settings of the Work could not be read. The server checks again anyway. */
export type ItemFileSwitch = 'on' | 'off' | 'unknown';

type ItemFileAction = 'export' | 'import';

type SwitchAnswer = {
    export_enabled?: boolean;
    import_enabled?: boolean;
    unavailable?: boolean;
} | null;

async function readSwitch(workId: string, action: ItemFileAction): Promise<ItemFileSwitch> {
    try {
        // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
        const response = await fetch(`/api/works/${workId}/${action}-items/settings`, {
            credentials: 'include',
        });
        const answer = (await response.json()) as SwitchAnswer;
        if (answer?.unavailable) return 'unknown';
        if (answer?.[`${action}_enabled`]) return 'on';
        return 'off';
    } catch {
        return 'unknown';
    }
}

/** Is the export or the import of items switched on for this Work? `null` until that is asked. */
export function useItemFileSwitch(workId: string, action: ItemFileAction) {
    const [state, setState] = useState<ItemFileSwitch | null>(null);

    useEffect(() => {
        let isCancelled = false;
        void readSwitch(workId, action).then((read) => {
            if (!isCancelled) {
                setState(read);
            }
        });
        return () => {
            isCancelled = true;
        };
    }, [workId, action]);

    const askAgain = useCallback(async () => {
        const read = await readSwitch(workId, action);
        setState(read);
        return read;
    }, [workId, action]);

    return { state, askAgain };
}
