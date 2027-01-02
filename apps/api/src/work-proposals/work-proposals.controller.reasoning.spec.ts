// The service's module graph reaches the ESM-only `better-auth`, which this CJS Jest cannot parse.
jest.mock('./work-proposals.service', () => ({ WorkProposalsApiService: class {} }));

import { WorkProposalsController } from './work-proposals.controller';
import type { AuthenticatedUser } from '../auth/types/auth.types';

describe('WorkProposalsController: the reasoning of an Idea', () => {
    const auth = { userId: 'u1' } as AuthenticatedUser;
    const idea = (id: string, reasoning: string) =>
        ({ id, userId: 'u1', title: id, description: 'd', status: 'pending', reasoning }) as never;

    it('leaves out the internal note older Ideas typed by a person still store', async () => {
        const service = {
            list: jest
                .fn()
                .mockResolvedValue([
                    idea('typed', 'Manually entered by user via +Add (spec §3.4).'),
                    idea('proposed', 'Your last two Works were about cats.'),
                ]),
        };
        const controller = new WorkProposalsController(service as never, {} as never);

        const listed = await controller.list(auth, {} as never, {} as never);

        expect(listed.map((row) => row.reasoning)).toEqual([
            '',
            'Your last two Works were about cats.',
        ]);
    });
});
