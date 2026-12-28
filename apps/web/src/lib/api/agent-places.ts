import 'server-only';
import type { AgentPlace, AgentPlaceScope } from '@/lib/agent-places';
import { markdownExcerpt } from '@/lib/markdown/markdown-excerpt';
import { WorkMemberRole } from './enums';
import { missionsAPI } from './missions';
import { workAPI, type Work } from './work';
import { workProposalsAPI } from './work-proposals';

/** The most the API gives in one answer, so that no Work is missing from the choice. */
const WORKS_LIMIT = 1000;
const IDEA_LABEL_LENGTH = 80;

function isOwnWork(work: Work): boolean {
    return work.userRole === undefined || work.userRole === WorkMemberRole.OWNER;
}

async function readMissions(): Promise<AgentPlace[]> {
    const missions = await missionsAPI.list();
    return missions.map((mission) => ({ id: mission.id, label: mission.title }));
}

async function readIdeas(): Promise<AgentPlace[]> {
    const ideas = await workProposalsAPI.list([
        'pending',
        'queued',
        'building',
        'failed',
        'accepted',
    ]);
    return ideas.map((idea) => {
        const excerpt = markdownExcerpt(idea.description, IDEA_LABEL_LENGTH);
        return { id: idea.id, label: idea.title ?? (excerpt || idea.id) };
    });
}

async function readWorks(): Promise<AgentPlace[]> {
    const { works } = await workAPI.getAll({ limit: WORKS_LIMIT });
    return works.filter(isOwnWork).map((work) => ({ id: work.id, label: work.name || work.slug }));
}

const READ_PLACES: Record<AgentPlaceScope, () => Promise<AgentPlace[]>> = {
    mission: readMissions,
    idea: readIdeas,
    work: readWorks,
};

/** The caller's own Missions, Ideas or Works an Agent can be put in. */
export async function readAgentPlaces(scope: AgentPlaceScope): Promise<AgentPlace[]> {
    return READ_PLACES[scope]();
}
