import { bffProxy } from '@/lib/api/bff-proxy';
import {
    appRuntimeApiUrl,
    forwardAppRuntimeCall,
    invalidIdResponse,
    isUuid,
} from '@/lib/api/app-runtime-bff';

type RouteContext = { params: Promise<{ id: string }> };

/** When the community pull requests of a Work were last checked, and what stopped the check. */
export const GET = bffProxy<RouteContext>(async ({ headers }, ctx) => {
    const { id } = await ctx.params;
    if (!isUuid(id)) return invalidIdResponse();
    return forwardAppRuntimeCall(appRuntimeApiUrl(id, '/community-prs/status'), {
        method: 'GET',
        headers,
    });
});

/** Checks them now. The answer comes when the check is done, which can take minutes. */
export const POST = bffProxy<RouteContext>(async ({ headers }, ctx) => {
    const { id } = await ctx.params;
    if (!isUuid(id)) return invalidIdResponse();
    return forwardAppRuntimeCall(appRuntimeApiUrl(id, '/process-community-prs'), {
        method: 'POST',
        headers,
    });
});
