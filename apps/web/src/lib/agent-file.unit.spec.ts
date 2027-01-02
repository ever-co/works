import { describe, expect, it } from 'vitest';
import { agentFileName, readAgentFile } from './agent-file';

function agentFile(over: Record<string, unknown> = {}) {
    return {
        version: 1,
        meta: { exportedAt: '2026-12-28T10:00:00.000Z', sourceAgentId: 'a-1', sourceUserId: 'u-1' },
        identity: {
            name: 'Press contact',
            slug: 'press-contact',
            title: 'Writes to journalists',
            capabilities: null,
            scope: 'work',
        },
        model: { aiProviderId: null, modelId: null, maxSkillContextTokens: 4000 },
        runtime: {
            permissions: { canAssignTasks: true, canSpend: false },
            targets: [{ type: 'work', id: 'w-1' }],
            heartbeatCadence: null,
            idleBehavior: 'propose',
            pauseAfterFailures: 3,
        },
        avatar: { mode: 'image', icon: null, imageUploadId: 'up-1' },
        files: { soulMd: '# Soul', agentsMd: 'Rules', heartbeatMd: ' ', toolsMd: null },
        skillBindings: [],
        budget: [],
        ...over,
    };
}

describe('readAgentFile', () => {
    it('tells what is in the file', () => {
        const reading = readAgentFile(JSON.stringify(agentFile()));

        expect(reading).toMatchObject({
            ok: true,
            preview: {
                name: 'Press contact',
                title: 'Writes to journalists',
                instructionFiles: 2,
                permissions: ['canAssignTasks'],
            },
        });
    });

    it('leaves out what belongs to the workspace the file came from', () => {
        const reading = readAgentFile(JSON.stringify(agentFile()));
        const text = JSON.stringify(reading);

        for (const id of ['a-1', 'u-1', 'w-1', 'up-1']) {
            expect(text).not.toContain(`"${id}"`);
        }
    });

    it.each([
        ['no JSON', 'hello'],
        ['another JSON file', JSON.stringify({ name: 'package', version: '1.0.0' })],
        ['a list', '[]'],
        ['an Agent without its files', JSON.stringify(agentFile({ files: undefined }))],
    ])('says that %s is not an Agent', (_name, text) => {
        expect(readAgentFile(text)).toEqual({ ok: false, problem: 'notAnAgent' });
    });

    it('knows a file of a newer version', () => {
        const text = JSON.stringify(agentFile({ version: 2 }));

        expect(readAgentFile(text)).toEqual({ ok: false, problem: 'newerVersion' });
    });

    it('names the file after the Agent', () => {
        expect(agentFileName('press-contact')).toBe('press-contact.agent.json');
    });
});
