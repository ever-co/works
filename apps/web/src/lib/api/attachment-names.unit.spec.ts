import { beforeEach, describe, expect, it, vi } from 'vitest';

const { serverMutationMock } = vi.hoisted(() => ({ serverMutationMock: vi.fn() }));

vi.mock('./server-api', () => ({
    serverFetch: vi.fn(),
    serverMutation: serverMutationMock,
    ApiResponseError: class ApiResponseError extends Error {},
}));

import { agentsAPI } from './agents';
import { missionsAPI } from './missions';
import { tasksAPI } from './tasks';
import { workProposalsAPI } from './work-proposals';

const ATTACH = [
    {
        kind: 'an Agent',
        attach: (name?: string) => agentsAPI.addAttachment('id-1', 'upload-1', name),
    },
    {
        kind: 'a Mission',
        attach: (name?: string) => missionsAPI.addAttachment('id-1', 'upload-1', name),
    },
    {
        kind: 'an Idea',
        attach: (name?: string) => workProposalsAPI.addAttachment('id-1', 'upload-1', name),
    },
    {
        kind: 'a Task',
        attach: (name?: string) => tasksAPI.addAttachment('id-1', 'upload-1', 'initial', name),
    },
];

describe.each(ATTACH)('attaching a file to $kind', ({ attach }) => {
    const sentBody = () => JSON.parse(JSON.stringify(serverMutationMock.mock.calls[0][0].data));

    beforeEach(() => {
        serverMutationMock.mockReset();
        serverMutationMock.mockResolvedValue({ id: 'att-1' });
    });

    it('sends the name of the file', async () => {
        await attach('notes.txt');

        expect(sentBody()).toMatchObject({ uploadId: 'upload-1', filename: 'notes.txt' });
    });

    it('sends no name field when the caller has none', async () => {
        await attach();

        expect(sentBody()).not.toHaveProperty('filename');
    });
});
