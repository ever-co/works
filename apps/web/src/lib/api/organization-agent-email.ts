import 'server-only';
import type { AgentInboxDto, EmailSendPolicyOverride } from '@ever-works/contracts';
import {
    agentMailRows,
    type OrganizationAgentMailRow,
    type OrganizationSendPolicyView,
} from '../organization-email-policy';
import type { Agent, ListAgentsResponse } from './agents';
import { serverFetch, serverMutation } from './server-api';

const POLICY_ENDPOINT = '/email/organization/send-policy';

/** The most Agents the API hands over at once. */
const AGENTS_PER_PAGE = 200;

/** Every Agent the person has in the organization, page by page. */
async function listOwnAgents(organizationSlug: string): Promise<Agent[]> {
    const agents: Agent[] = [];
    let isComplete = false;
    while (!isComplete) {
        const page = await serverFetch<ListAgentsResponse>(
            `/agents?limit=${AGENTS_PER_PAGE}&offset=${agents.length}`,
            { organizationSlug },
        );
        agents.push(...page.data);
        isComplete = page.data.length < AGENTS_PER_PAGE;
    }
    return agents;
}

/**
 * How the Agents of ONE organization send e-mail. The settings page lets the
 * person choose the organization, so each call names it; the API checks that
 * they belong to it, and that they may change it.
 */
export const organizationAgentEmailAPI = {
    getPolicy: (organizationSlug: string) =>
        serverFetch<OrganizationSendPolicyView>(POLICY_ENDPOINT, { organizationSlug }),

    updatePolicy: (organizationSlug: string, changes: EmailSendPolicyOverride) =>
        serverMutation<OrganizationSendPolicyView>({
            method: 'PATCH',
            endpoint: POLICY_ENDPOINT,
            data: changes,
            wrapInData: false,
            organizationSlug,
        }),

    async listAgents(organizationSlug: string): Promise<OrganizationAgentMailRow[]> {
        const [agents, { inboxes }] = await Promise.all([
            listOwnAgents(organizationSlug),
            serverFetch<{ inboxes: AgentInboxDto[] }>('/email/inboxes', { organizationSlug }),
        ]);
        const agentsInUse = agents.filter((agent) => agent.status !== 'archived');
        return agentMailRows(agentsInUse, inboxes);
    },
};
