import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

// The request types only need enums and lists of these packages, whose own code does not load
// here. The rule for the name uses nothing from them.
jest.mock('@ever-works/agent/agents', () => ({
    AGENT_GUARDRAIL_MODES: ['off'],
    AgentAvatarMode: { INITIALS: 'initials' },
    AgentIdleBehavior: { IDLE: 'idle' },
    AgentScope: { TENANT: 'tenant' },
    AgentStatus: { DRAFT: 'draft' },
}));
jest.mock('@ever-works/agent/agent-approvals', () => ({
    AGENT_ACTION_PROPOSAL_ACTION_TYPES: ['commit'],
}));
jest.mock('@ever-works/agent/validation', () => ({ MergePolicyDto: class {} }));
jest.mock('@ever-works/agent/missions', () => ({ MissionType: { ONE_SHOT: 'one-shot' } }));
jest.mock('@ever-works/agent/work-agent', () => ({
    SUPPORTED_AUTO_GENERATE_CADENCE_PATTERN: /^$/,
}));
jest.mock('@ever-works/agent/tasks-domain', () => ({
    RECURRENCE_MAX_OPEN_INSTANCES_LIMIT: 1,
    RUN_BATCH_MAX_TASKS: 1,
    TaskPriority: { P3: 'p3' },
    TaskStatus: { TODO: 'todo' },
}));
jest.mock('@ever-works/agent/dto', () => ({
    AcceptanceCheckDto: class {},
    TaskExtraRepoDto: class {},
}));
jest.mock('@ever-works/agent/user-research', () => ({
    WorkProposalSource: { MANUAL: 'manual' },
    WorkProposalStatus: { PENDING: 'pending' },
}));
jest.mock('@ever-works/agent/entities', () => ({ IdeaFailureKind: { ERROR: 'error' } }));

import { AddAgentAttachmentDto } from '../agents/dto/agent.dto';
import { AddMissionAttachmentDto } from '../missions/dto/mission.dto';
import { AddAttachmentDto } from '../tasks/tasks.dto';
import { AddWorkProposalAttachmentDto } from '../work-proposals/dto/work-proposal.dto';

const SHA256 = 'a'.repeat(64);
const UUID = '11111111-1111-4111-8111-111111111111';

const REQUESTS = [
    { kind: 'an Agent', Request: AddAgentAttachmentDto, uploadId: SHA256 },
    { kind: 'a Mission', Request: AddMissionAttachmentDto, uploadId: SHA256 },
    { kind: 'an Idea', Request: AddWorkProposalAttachmentDto, uploadId: SHA256 },
    { kind: 'a Task', Request: AddAttachmentDto, uploadId: UUID },
];

describe.each(REQUESTS)('the name of a file attached to $kind', ({ Request, uploadId }) => {
    const request = (body: Record<string, unknown>) =>
        plainToInstance(Request as new () => { filename?: string | null }, { uploadId, ...body });
    const errorCount = (body: Record<string, unknown>) =>
        validateSync(request(body), { whitelist: true, forbidNonWhitelisted: true }).length;

    it('is optional, as clients without it send none', () => {
        expect(errorCount({})).toBe(0);
        expect(errorCount({ filename: null })).toBe(0);
    });

    it('is taken in any alphabet', () => {
        expect(errorCount({ filename: 'план сада.png' })).toBe(0);
    });

    it('is cleaned as the name of an upload is', () => {
        expect(request({ filename: 'photo\u202egnp.exe' }).filename).toBe('photo_gnp.exe');
    });

    it.each([42, 'x'.repeat(513)])('is refused as %s', (filename) => {
        expect(errorCount({ filename })).toBe(1);
    });
});
