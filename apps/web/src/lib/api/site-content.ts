import 'server-only';
import { serverFetch, serverMutation } from './server-api';
import type {
    SaveWorkSiteContentRequest,
    SaveWorkSiteContentResponse,
    WorkSiteContentResponse,
} from '@ever-works/contracts/api';

/** The home page copy of a blog, website, landing page or knowledge base. */
export const siteContentAPI = {
    get: (workId: string) =>
        serverFetch<WorkSiteContentResponse>(`/works/${encodeURIComponent(workId)}/site-content`),
    save: (workId: string, data: SaveWorkSiteContentRequest) =>
        serverMutation<SaveWorkSiteContentResponse>({
            endpoint: `/works/${encodeURIComponent(workId)}/site-content`,
            method: 'PUT',
            data,
            wrapInData: false,
        }),
};
