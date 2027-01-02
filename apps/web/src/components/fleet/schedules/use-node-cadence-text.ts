'use client';

import { fleetScheduleCadenceRaw, type FleetScheduleCadence } from '@ever-works/contracts';
import { useCadenceText } from '@/components/schedules/use-cadence-text';

/** How often a schedule on a computer runs, in the words of the Schedules view. */
export function useNodeCadenceText() {
    const cadenceText = useCadenceText();

    return (cadence: FleetScheduleCadence, cadenceHuman: string): string =>
        cadenceText({
            cadenceRaw: fleetScheduleCadenceRaw(cadence),
            cadenceHuman,
            sourceType: 'node_schedule',
        });
}
