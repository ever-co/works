import { CommandRefusal } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { FLEET_CLI_UUID } from '../fleet/fleet-output';

export const IDEA_STATUSES = ['pending', 'queued', 'building', 'failed', 'accepted', 'dismissed'];

export interface Idea {
    id: string;
    title: string;
    description: string;
    /** `accepted` is an Idea that became a Work. */
    status: 'pending' | 'queued' | 'building' | 'failed' | 'accepted' | 'dismissed';
    /** The Work it became. */
    acceptedWorkId?: string | null;
    missionId?: string | null;
    suggestedKind?: string | null;
    failureMessage?: string | null;
    failureKind?: string | null;
    generatedAt: string;
}

export function requireIdeaId(id: string): void {
    if (!FLEET_CLI_UUID.test(id)) {
        throw new CommandRefusal(
            'invalid',
            `"${id}" is not the id of an Idea. "works idea list" shows the ids.`,
            { option: '<idea>' },
        );
    }
}

export async function loadIdea(id: string): Promise<Idea> {
    requireIdeaId(id);
    return fleetRequest<Idea>({ method: 'GET', path: `/me/work-proposals/${id}` });
}
