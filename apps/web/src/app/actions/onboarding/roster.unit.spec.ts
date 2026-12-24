import { beforeEach, describe, expect, it, vi } from 'vitest';
import de from '../../../../messages/de.json';

const { startRoster } = vi.hoisted(() => ({ startRoster: vi.fn() }));

vi.mock('@/lib/api/server-api', () => {
    class ApiResponseError extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
            readonly code?: string,
            readonly details?: Record<string, unknown>,
        ) {
            super(message);
        }
    }
    return { ApiResponseError };
});
vi.mock('@/lib/api/onboarding', () => ({ onboardingAPI: { provisionRoster: startRoster } }));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');
    return {
        getTranslations: (namespace: 'onboarding.rosterStep') =>
            Promise.resolve(createTranslator({ locale: 'de', messages: de, namespace })),
    };
});

import { ApiResponseError } from '@/lib/api/server-api';
import { provisionRoster } from './roster';

const REQUEST = { lanes: [{ laneKey: 'coordination' as const, name: 'Mia' }] };

const ALREADY_RUNNING_BODY = {
    statusCode: 409,
    error: 'roster_provision_in_flight',
    message: 'A roster is already being set up.',
    runId: 'run-1',
};

function refusal(body: { statusCode: number; error: string; message: string }) {
    return new ApiResponseError(body.message, body.statusCode, undefined, body);
}

describe('provisionRoster refusals', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('says in the page language that the agents are already being set up', async () => {
        startRoster.mockRejectedValueOnce(refusal(ALREADY_RUNNING_BODY));

        await expect(provisionRoster(REQUEST)).resolves.toEqual({
            success: false,
            error: de.onboarding.rosterStep.alreadyRunning,
        });
    });

    it('keeps the reason of any other conflict', async () => {
        const otherConflict = {
            statusCode: 409,
            error: 'Conflict',
            message: 'This name is taken.',
        };
        startRoster.mockRejectedValueOnce(refusal(otherConflict));

        await expect(provisionRoster(REQUEST)).resolves.toEqual({
            success: false,
            error: 'This name is taken.',
        });
    });
});
