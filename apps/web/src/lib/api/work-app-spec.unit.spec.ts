import { beforeEach, describe, expect, it, vi } from 'vitest';
import { serverMutation } from './server-api';
import { workAppSpecAPI } from './work-app-spec';

vi.mock('./server-api', () => ({ serverFetch: vi.fn(), serverMutation: vi.fn() }));

describe('checking an App spec', () => {
    beforeEach(() => vi.mocked(serverMutation).mockReset());

    it('changes nothing when it reads the text that was sent', async () => {
        await workAppSpecAPI.validate('work-1', { source: 'content', content: 'name: shop' });

        expect(serverMutation).toHaveBeenCalledWith(
            expect.objectContaining({ changesNothing: true }),
        );
    });

    it('is a change when it starts a check of the branch', async () => {
        await workAppSpecAPI.validate('work-1', { source: 'branch' });

        expect(serverMutation).toHaveBeenCalledWith(
            expect.objectContaining({ changesNothing: false }),
        );
    });
});
