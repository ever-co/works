import {
    getWorkCapabilities,
    type ComparisonData,
    type ItemData,
    type KbDocumentDto,
    type KbTagDto,
} from '@ever-works/contracts';
import type { OrganizationResponse } from '@ever-works/contracts/api';
import type { ActivityLogEntry } from '@/lib/api/activity-log';
import type { Agent } from '@/lib/api/agents';
import type { ApiKeyListItem } from '@/lib/api/api-keys';
import type { ConversationSummary } from '@/lib/api/conversations';
import type { EmailAddress, EmailMessageListItem } from '@/lib/api/email-addresses';
import type { WorkMember } from '@/lib/api/members';
import type { Mission } from '@/lib/api/missions';
import type { NotificationChannel } from '@/lib/api/notification-channels';
import type { Notification } from '@/lib/api/notifications';
import type { UserPlugin } from '@/lib/api/plugins';
import type { DeploymentDomain } from '@/lib/api/plugins-capabilities/deploy';
import type { Skill, SkillCatalogEntry } from '@/lib/api/skills';
import type { Task } from '@/lib/api/tasks';
import type { TemplateCatalogItem } from '@/lib/api/templates';
import type { WebhookDelivery, WebhookSubscription } from '@/lib/api/webhooks';
import type { Work } from '@/lib/api/work';
import type { WorkProposal, WorkProposalStatus } from '@/lib/api/work-proposals';
import type { EndpointInput } from './generated/endpoint';
import { toArray } from './reports-aggregate';

/** No page reads this list, so the two facts the reports need are named here. */
interface Deployment {
    state: string;
    createdAt: string;
}

/** The pages of the app do not read these two facts of a Work. */
interface ListedWork extends Work {
    status: string;
    domainType?: string | null;
}

/**
 * One row of each list a report can read, as the API sends it. A report names its field
 * from here: a field that is not sent would put every row into one group, "Unknown".
 */
export interface ReportRows {
    '/api/tasks': Task;
    '/api/agents': Agent;
    '/api/me/missions': Mission;
    '/api/me/work-proposals': WorkProposal;
    '/api/works': ListedWork;
    '/api/skills': Skill;
    '/api/skills/catalog': SkillCatalogEntry;
    '/api/notifications': Notification;
    '/api/notification-channels': NotificationChannel;
    '/api/webhooks': WebhookSubscription;
    '/api/webhooks/deliveries': WebhookDelivery;
    '/api/plugins': UserPlugin;
    '/api/organizations': OrganizationResponse;
    '/api/templates': TemplateCatalogItem;
    '/api/conversations': ConversationSummary;
    '/api/activity-log': ActivityLogEntry;
    '/api/auth/api-keys': ApiKeyListItem;
    '/api/email/addresses': EmailAddress;
    '/api/email/messages': EmailMessageListItem;
    '/api/works/{workId}/members': WorkMember;
    '/api/works/{id}/items': ItemData;
    '/api/works/{id}/comparisons': ComparisonData;
    '/api/works/{id}/kb/documents': KbDocumentDto;
    '/api/works/{id}/kb/tags': KbTagDto;
    '/api/deploy/works/{id}/domains': DeploymentDomain;
    '/api/deploy/works/{id}/deployments': Deployment;
}

export type ReportPath = keyof ReportRows;

/** Facts the API sends in other words. `reportRows` adds them to each row. */
interface AddedFields {
    '/api/tasks': { scope: 'work' | 'idea' | 'mission' | 'tenant' };
    '/api/notification-channels': { enabled: boolean };
}

type AddedTo<P extends ReportPath> = P extends keyof AddedFields ? AddedFields[P] : object;

export type ReportField<P extends ReportPath> = Extract<
    keyof ReportRows[P] | keyof AddedTo<P>,
    string
>;

type Row = Record<string, unknown>;

/** The narrowest place a Task belongs to. */
function scopeOfTask(task: Row): AddedFields['/api/tasks']['scope'] {
    if (task.workId) return 'work';
    if (task.ideaId) return 'idea';
    if (task.missionId) return 'mission';
    return 'tenant';
}

const EVERY_IDEA: Record<WorkProposalStatus, true> = {
    pending: true,
    queued: true,
    building: true,
    accepted: true,
    dismissed: true,
    failed: true,
};

/** A list that leaves rows out unless they are asked for: Ideas come back pending only. */
export const REPORT_QUERIES: { readonly [P in ReportPath]?: EndpointInput['query'] } = {
    '/api/me/work-proposals': { statuses: Object.keys(EVERY_IDEA) },
};

/** `custom-<uuid>` is a template of the person, and some kinds of Work are built without one. */
function templateOfWork({ websiteTemplateId, kind }: Row): unknown {
    if (String(websiteTemplateId).startsWith('custom-')) return 'custom';
    if (websiteTemplateId) return websiteTemplateId;
    const hasWebsite = getWorkCapabilities(String(kind)).repos.website && kind !== 'app';
    return hasWebsite ? null : 'no_template';
}

export function reportRows(path: ReportPath, data: unknown): Row[] {
    const rows = toArray(data);
    if (path === '/api/tasks') {
        return rows.map((task) => ({ ...task, scope: scopeOfTask(task) }));
    }
    if (path === '/api/works') {
        return rows.map((work) => ({ ...work, websiteTemplateId: templateOfWork(work) }));
    }
    if (path === '/api/notification-channels') {
        return rows.map((channel) => ({ ...channel, enabled: !channel.disabledAt }));
    }
    return rows;
}
