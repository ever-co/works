import 'server-only';
import { serverFetch, serverMutation } from './server-api';

/** One place the person is signed in, as `GET /auth/sessions` names it. */
export interface AccountSession {
    id: string;
    /** `null` when the app that signed in did not name a browser we know. */
    browser: string | null;
    system: string | null;
    signedInAt: string;
    lastUsedAt: string;
    current: boolean;
}

export interface AccountSessionList {
    /** This session first, then the last used. At most 100. */
    items: AccountSession[];
    total: number;
}

export const accountSessionsAPI = {
    list: async () => {
        return serverFetch<AccountSessionList>('/auth/sessions');
    },

    end: async (id: string) => {
        return serverMutation<void>({
            endpoint: `/auth/sessions/${encodeURIComponent(id)}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },

    endOthers: async () => {
        return serverMutation<{ ended: number }>({
            endpoint: '/auth/sessions/sign-out-others',
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },
};
