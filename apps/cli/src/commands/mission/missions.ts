import { CommandRefusal } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { FLEET_CLI_UUID } from '../fleet/fleet-output';

export interface Mission {
    id: string;
    title: string;
    description: string;
    type: 'one-shot' | 'scheduled';
    status: 'active' | 'paused' | 'completed' | 'failed';
    /** How it went, when somebody said so while completing it. */
    outcome: string | null;
    completedAt: string | null;
    /** When a scheduled Mission runs, as a cron expression. */
    schedule: string | null;
    /** Whether the Ideas it finds are built without asking. */
    autoBuildWorks: boolean;
    /** What the platform wants said about the Mission it just created. */
    warnings?: string[];
    createdAt: string;
}

export function requireMissionId(id: string): void {
    if (!FLEET_CLI_UUID.test(id)) {
        throw new CommandRefusal(
            'invalid',
            `"${id}" is not the id of a Mission. "works mission list" shows the ids.`,
            { option: '<mission>' },
        );
    }
}

export async function loadMission(id: string): Promise<Mission> {
    requireMissionId(id);
    return fleetRequest<Mission>({ method: 'GET', path: `/me/missions/${id}` });
}

/** `pause`, `resume`, `complete` or `run-now` on one Mission. */
export async function changeMission<T = Mission>(
    id: string,
    action: string,
    body?: Record<string, unknown>,
): Promise<T> {
    requireMissionId(id);
    return fleetRequest<T>({ method: 'POST', path: `/me/missions/${id}/${action}`, body });
}
