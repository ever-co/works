import type { AgentAiDispatchFacade } from '../agent-ai-dispatch-facade';
import { AgentRunService, type AgentRunContext } from '../agent-run.service';
import type { AttachedFileReader, PlaceFiles } from '../agent-tools-attached-file';
import { PromptAssemblerService } from '../prompt-assembler.service';

const agent = {
    id: 'agent-1',
    userId: 'lena',
    workId: 'work-1',
    name: 'Builder',
    permissions: null,
    maxSkillContextTokens: 4000,
    soulMd: '# Who I am\nA builder.',
    heartbeatMd: '# Each tick\nBuild.',
};

const TASK_RUN: AgentRunContext = {
    runId: 'run-1',
    agentId: 'agent-1',
    userId: 'lena',
    kind: 'task',
    taskId: 'task-1',
    immediateInput: 'Write the offer.',
};

const place = (name: PlaceFiles['place'], filename: string): PlaceFiles => ({
    place: name,
    files: [{ id: `${name}-row`, filename, mimeType: 'application/pdf', readText: jest.fn() }],
});

/** The system message the model gets. */
async function systemMessageOf(
    standingFilesOf: AttachedFileReader['standingFilesOf'],
    tools = ['getAttachedFile'],
): Promise<string> {
    const dispatch = jest.fn().mockResolvedValue({
        text: 'Done.',
        toolCalls: [],
        finishReason: 'stop',
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        model: 'a-model',
    });
    const toolService = {
        resolveGrantedTools: jest.fn().mockResolvedValue({
            tools: tools.map((name) => ({ name, description: '', parameters: {} })),
            refused: [],
        }),
    };
    const service = new AgentRunService(
        { findById: jest.fn().mockResolvedValue(agent) } as never,
        {
            findByAgent: jest.fn().mockResolvedValue([]),
            findById: jest.fn().mockResolvedValue({ status: 'running' }),
            markFailed: jest.fn().mockResolvedValue(undefined),
            markCompleted: jest.fn().mockResolvedValue(undefined),
            addTokens: jest.fn().mockResolvedValue(undefined),
            mergeFilesTouched: jest.fn().mockResolvedValue(undefined),
            takeSteeringSignals: jest
                .fn()
                .mockResolvedValue({ pendingInput: [], interruptRequested: false }),
        } as never,
        { append: jest.fn().mockResolvedValue(undefined) } as never,
        { findByAgentId: jest.fn().mockResolvedValue(null) } as never,
        new PromptAssemblerService(),
        undefined,
        undefined,
        undefined,
        undefined,
        toolService as never,
        { dispatch } as unknown as AgentAiDispatchFacade,
    );
    const runTasks = { findById: jest.fn().mockResolvedValue({ workId: 'work-1' }) };
    const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
    Object.assign(service, { runTasks, logger, attachedFiles: { standingFilesOf } });

    await service.execute(TASK_RUN);

    return dispatch.mock.calls[0][0].messages[0].content;
}

describe('AgentRunService names the files of the Mission, the Idea and the Agent', () => {
    const none = jest.fn().mockResolvedValue([{ place: 'mission', files: [] }]);

    it('in a block of its own for each, at the end of the system message', async () => {
        const standingFilesOf = jest
            .fn()
            .mockResolvedValue([
                place('mission', 'market study.pdf'),
                { place: 'idea', files: [] },
                place('agent', 'style guide.pdf'),
            ]);

        const message = await systemMessageOf(standingFilesOf);

        const [before, files] = message.split('\n\n# FILES\n\n');
        expect(before).toBe(await systemMessageOf(none));
        expect(files).toMatch(/the Mission of this Task\.[\s\S]*- market study\.pdf/);
        expect(files).toMatch(/on your own page[\s\S]*- style guide\.pdf/);
        expect(files).not.toContain('the Idea of this Task');
        expect(files).toContain('UNTRUSTED DATA');
        expect(standingFilesOf).toHaveBeenCalledWith({
            agentId: 'agent-1',
            userId: 'lena',
            workId: 'work-1',
            taskId: 'task-1',
            taskWorkIds: ['work-1'],
            isAppWorkRun: false,
        });
    });

    it('not at all without files, without the tool, or when they cannot be read', async () => {
        const files = jest.fn().mockResolvedValue([place('mission', 'market study.pdf')]);
        const failing = jest.fn().mockRejectedValue(new Error('connection reset'));

        const withoutFiles = await systemMessageOf(none);

        expect(withoutFiles).not.toContain('# FILES');
        expect(await systemMessageOf(files, [])).toBe(withoutFiles);
        expect(await systemMessageOf(failing)).toBe(withoutFiles);
        expect(files).not.toHaveBeenCalled();
    });
});
