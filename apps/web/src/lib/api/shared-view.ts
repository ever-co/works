import 'server-only';
import type {
    PublishedBoardDto,
    SharedViewSettingsDto,
    UpdateSharedViewDto,
} from '@ever-works/contracts/api';
import { serverFetch, serverMutation } from './server-api';
import type { TeamsOrganization } from './teams';

const sharedViewPath = (organizationId: string) =>
    `/organizations/${encodeURIComponent(organizationId)}/shared-view`;

/** Settings → Sharing. The API sends the link to the owner only, and answers 404 to anyone else's change. */
export const sharedViewAPI = {
    /** Throws when the list cannot be read: an empty one would say there is no Organization. */
    organizations: () => serverFetch<TeamsOrganization[]>('/organizations', { method: 'GET' }),

    get: (organizationId: string) =>
        serverFetch<SharedViewSettingsDto>(sharedViewPath(organizationId), { cache: 'no-store' }),

    /** Turns sharing on. A link that was turned off before is the same one again. */
    enable: (organizationId: string) =>
        serverMutation<SharedViewSettingsDto>({
            endpoint: sharedViewPath(organizationId),
            method: 'POST',
            data: {},
            wrapInData: false,
        }),

    /** Answers 409 when the link was already regenerated since `expectedRotationCount` was read. */
    regenerate: (organizationId: string, expectedRotationCount: number) =>
        serverMutation<SharedViewSettingsDto>({
            endpoint: `${sharedViewPath(organizationId)}/regenerate`,
            method: 'POST',
            data: { expectedRotationCount },
            wrapInData: false,
        }),

    update: (organizationId: string, changes: UpdateSharedViewDto) =>
        serverMutation<SharedViewSettingsDto>({
            endpoint: sharedViewPath(organizationId),
            method: 'PATCH',
            data: changes,
            wrapInData: false,
        }),

    /** What a visitor would see now, whether or not sharing is on. */
    preview: (organizationId: string) =>
        serverFetch<PublishedBoardDto>(`${sharedViewPath(organizationId)}/preview`, {
            cache: 'no-store',
        }),
};
