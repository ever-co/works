import { NotFoundException } from '@nestjs/common';
import { SKILL_CAPTURE_RUN_STEP } from '@ever-works/contracts';
import type { AgentRunLog } from '../../entities/agent-run-log.entity';
import type { Skill } from '../../entities/skill.entity';
import type { SkillCapturePayload } from '../../tasks/skill-capture.types';
import type { SkillDraftAnswer } from '../skill-capture-draft';
import { SkillCaptureService } from '../skill-capture.service';
import { SkillsService } from '../skills.service';

const OMAR = '11111111-1111-4111-8111-111111111111';
const AGENT = '22222222-2222-4222-8222-222222222222';
const RUN = '33333333-3333-4333-8333-333333333333';
const STRANGER = '44444444-4444-4444-8444-444444444444';
/** Asked for in 1970: no worker takes this draft any more. */
const STRANDED_MARK = 'draft:waiting:1000:00c0ffee';
/** Split, so that no scanner takes this file for one that holds a key. */
const LEAKED_KEY = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');

const WRITTEN: SkillDraftAnswer = {
    title: 'Refund a double charge',
    whenToUse: 'Use this when a customer says the same invoice was charged twice.',
    steps: [
        'Search the payments of the last 30 days for two charges of the same amount.',
        'Refund the newer charge and keep the older one.',
        'Tell the customer which charge was refunded and when the money arrives.',
    ],
    edgeCases: ['The refund was refused at first because the charge was not settled yet.'],
    tags: ['Refunds', 'billing'],
};

function line(step: string, message: string): Partial<AgentRunLog> {
    return { runId: RUN, level: 'INFO', step, message, metadata: null };
}

/** The rows of one account, and a provider that answers what the test says. */
function setUp(options: { status?: string; logs?: Partial<AgentRunLog>[] } = {}) {
    const rows = new Map<string, Skill>();
    const bindings: Array<Record<string, unknown>> = [];
    const logs = options.logs ?? [
        line('user-message', 'marie@example.com was charged twice for invoice 4417'),
        line('tool-invocation', `payments.search called with key ${LEAKED_KEY}`),
        line('assistant-message', 'I refunded the newer charge. Her phone is +33 6 12 34 56 78.'),
    ];
    const matches = (row: Skill | undefined, userId: string, mark: string) =>
        row?.userId === userId && row.contentHash === mark && row.reviewState === 'proposed';
    const skills = {
        create: jest.fn(async (data: Partial<Skill>) => {
            const row = { id: `skill-${rows.size + 1}`, ...data } as Skill;
            rows.set(row.id, row);
            return { ...row };
        }),
        findByIdAndUser: jest.fn(async (id: string, userId: string) => {
            const row = rows.get(id);
            return row?.userId === userId ? { ...row } : null;
        }),
        findByCapturedRun: jest.fn(async (runId: string, userId: string) => {
            const row = [...rows.values()].find((entry) => entry.capturedFromRunId === runId);
            return row?.userId === userId ? { ...row } : null;
        }),
        findByOwnerSlug: jest.fn(async () => null),
        findTitlesOfOwner: jest.fn(async () => []),
        updateByIdAndUser: jest.fn(async (id: string, _userId: string, data: Partial<Skill>) => {
            Object.assign(rows.get(id)!, data);
        }),
        updateUnwrittenDraft: jest.fn(
            async (id: string, userId: string, mark: string, data: Partial<Skill>) => {
                const row = rows.get(id);
                if (!matches(row, userId, mark)) return false;
                Object.assign(row!, data);
                return true;
            },
        ),
        deleteUnwrittenDraft: jest.fn(async (id: string, userId: string, mark: string) => {
            if (!matches(rows.get(id), userId, mark)) return false;
            return rows.delete(id);
        }),
    };
    const agents = {
        findByIdAndUser: jest.fn(async (id: string, userId: string) =>
            id === AGENT && userId === OMAR ? { id } : null,
        ),
    };
    const runs = {
        findByIdAndUser: jest.fn(async (id: string, userId: string) => {
            if (id !== RUN || userId !== OMAR) return null;
            return {
                id,
                userId,
                agentId: AGENT,
                status: options.status ?? 'completed',
                summary: 'The customer got her money back.',
            };
        }),
    };
    const runLogs = {
        findByRun: jest.fn(async () => logs),
        findLatestByStep: jest.fn(
            async (_runId: string, step: string) =>
                [...logs].reverse().find((entry) => entry.step === step) ?? null,
        ),
        append: jest.fn(async (entry: Partial<AgentRunLog>) => {
            logs.push(entry);
            return entry;
        }),
    };
    const ai = { askJson: jest.fn(async () => ({ result: WRITTEN })) };
    const service = new SkillsService(
        skills as never,
        {
            findBySkillId: jest.fn(async () => bindings),
            create: jest.fn(async (binding: Record<string, unknown>) => {
                bindings.push(binding);
                return binding;
            }),
        } as never,
        undefined,
        undefined,
        agents as never,
    );
    const dispatch = jest.fn(async (_payload: SkillCapturePayload) => 'job-1');
    const capture = new SkillCaptureService(
        service,
        skills as never,
        runs as never,
        runLogs as never,
        agents as never,
        ai as never,
        { dispatchSkillCapture: dispatch },
    );
    const draft = (skillId: string) =>
        capture.draftFromRun({ skillId, runId: RUN, userId: OMAR, keepTitle: false });
    return { capture, draft, dispatch, rows, bindings, logs, ai, service };
}

describe('SkillCaptureService', () => {
    it('writes a finished run into a Skill that waits for a review', async () => {
        const { capture, draft, rows, bindings } = setUp();

        const started = await capture.start(OMAR, { runId: RUN });
        expect(started.state).toBe('drafting');
        await expect(draft(started.skillId!)).resolves.toEqual({ status: 'drafted' });

        const skill = rows.get(started.skillId!)!;
        expect(skill.title).toBe('Refund a double charge');
        expect(skill.slug).toBe('refund-a-double-charge');
        expect(skill.instructionsMd).toContain('## Steps\n\n1. Search the payments');
        expect(skill.instructionsMd).toContain('## Edge cases\n\n- The refund was refused');
        expect(skill.frontmatter.tags).toEqual(['refunds', 'billing']);
        expect(skill.reviewState).toBe('proposed');
        expect(bindings).toEqual([
            expect.objectContaining({ targetType: 'agent', targetId: AGENT }),
        ]);
        const status = await capture.statusOf(OMAR, RUN);
        expect(status).toMatchObject({ state: 'needs_review', skillId: skill.id });
    });

    it('keeps keys and personal data of the run away from the model and out of the Skill', async () => {
        const { capture, draft, rows, ai } = setUp();
        ai.askJson.mockResolvedValue({
            result: {
                ...WRITTEN,
                steps: ['Write to marie@example.com about it.', ...WRITTEN.steps],
            },
        });

        const { skillId } = await capture.start(OMAR, { runId: RUN });
        await draft(skillId!);

        const [prompt] = ai.askJson.mock.calls[0] as unknown as [string];
        expect(prompt).toContain('was charged twice');
        for (const secret of [LEAKED_KEY, 'marie@example.com', '12 34 56']) {
            expect(prompt).not.toContain(secret);
            expect(rows.get(skillId!)!.instructionsMd).not.toContain(secret);
        }
    });

    it('answers a second request for the same run with the same Skill', async () => {
        const { capture, rows } = setUp();

        const first = await capture.start(OMAR, { runId: RUN });
        const second = await capture.start(OMAR, { runId: RUN, title: 'Another one' });

        expect(second).toEqual(first);
        expect(rows.size).toBe(1);
    });

    it.each(['failed', 'cancelled', 'running'])('refuses a run that is %s', async (status) => {
        const { capture, rows } = setUp({ status });

        await expect(capture.start(OMAR, { runId: RUN })).rejects.toMatchObject({
            response: { code: 'runNotCompleted', status },
        });
        expect(rows.size).toBe(0);
    });

    it('does not find the run of somebody else', async () => {
        const { capture } = setUp();

        await expect(capture.start(STRANGER, { runId: RUN })).rejects.toThrow(NotFoundException);
        await expect(capture.statusOf(STRANGER, RUN)).rejects.toThrow(NotFoundException);
    });

    it('leaves no Skill behind when the run holds no work, and says so in its log', async () => {
        const { capture, draft, rows, logs, ai } = setUp({
            logs: [line('user-message', 'hello?')],
        });

        const { skillId } = await capture.start(OMAR, { runId: RUN });
        await expect(draft(skillId!)).resolves.toEqual({ status: 'nothing_usable' });

        expect(ai.askJson).not.toHaveBeenCalled();
        expect(rows.size).toBe(0);
        expect(logs[logs.length - 1].step).toBe(SKILL_CAPTURE_RUN_STEP);
        await expect(capture.statusOf(OMAR, RUN)).resolves.toMatchObject({
            state: 'none',
            lastOutcome: 'nothing_usable',
        });
    });

    it('throws a draft away that carries a key', async () => {
        const { capture, draft, rows, ai } = setUp();
        ai.askJson.mockResolvedValue({
            result: { ...WRITTEN, steps: [`Sign in with ${LEAKED_KEY}.`, ...WRITTEN.steps] },
        });

        const { skillId } = await capture.start(OMAR, { runId: RUN });

        await expect(draft(skillId!)).resolves.toEqual({ status: 'rejected' });
        expect(rows.size).toBe(0);
    });

    it('says that the model failed and lets the person ask again', async () => {
        const { capture, draft, ai } = setUp();
        ai.askJson.mockRejectedValueOnce(new Error('no provider'));

        const first = await capture.start(OMAR, { runId: RUN });
        await expect(draft(first.skillId!)).resolves.toEqual({ status: 'failed' });

        const again = await capture.start(OMAR, { runId: RUN });
        await expect(draft(again.skillId!)).resolves.toEqual({ status: 'drafted' });
    });

    it('keeps what a person wrote while the draft was on its way', async () => {
        const { capture, draft, rows, service, ai } = setUp();
        const { skillId } = await capture.start(OMAR, { runId: RUN });
        ai.askJson.mockImplementation(async () => {
            await service.update(OMAR, skillId!, { instructionsMd: 'My own words.' });
            return { result: WRITTEN };
        });

        await expect(draft(skillId!)).resolves.toEqual({ status: 'gone' });
        expect(rows.get(skillId!)!.instructionsMd).toBe('My own words.');
    });

    it('attaches the draft in the workspace of the Skill, also outside a request', async () => {
        const { capture, draft, rows, bindings } = setUp();
        const { skillId } = await capture.start(OMAR, { runId: RUN });
        const workspace = { tenantId: 'tenant-1', organizationId: 'organization-1' };
        Object.assign(rows.get(skillId!)!, workspace);

        await draft(skillId!);

        expect(bindings).toEqual([expect.objectContaining(workspace)]);
    });

    it('keeps the title and the description a person gave the draft on its way', async () => {
        const { capture, draft, rows, service, ai } = setUp();
        const { skillId } = await capture.start(OMAR, { runId: RUN });
        const typed = { title: 'Our refund rules', description: 'For double charges only.' };
        ai.askJson.mockImplementation(async () => {
            await service.update(OMAR, skillId!, typed);
            return { result: WRITTEN };
        });

        await expect(draft(skillId!)).resolves.toEqual({ status: 'drafted' });
        expect(rows.get(skillId!)).toMatchObject(typed);
        expect(rows.get(skillId!)!.instructionsMd).toContain('## Steps');
    });

    it('starts a stranded draft again under the title and the owner asked for now', async () => {
        const { capture, dispatch, rows, bindings } = setUp();
        const { skillId } = await capture.start(OMAR, { runId: RUN });
        rows.get(skillId!)!.contentHash = STRANDED_MARK;

        const again = await capture.start(OMAR, {
            runId: RUN,
            title: 'Our refund rules',
            ownerType: 'tenant',
        });
        expect(again).toMatchObject({ state: 'drafting', skillId, title: 'Our refund rules' });
        await capture.draftFromRun(dispatch.mock.lastCall![0]);

        expect(rows.size).toBe(1);
        expect(rows.get(skillId!)).toMatchObject({
            title: 'Our refund rules',
            slug: 'our-refund-rules',
            ownerType: 'tenant',
            ownerId: OMAR,
        });
        expect(bindings).toEqual([expect.objectContaining({ targetType: 'tenant' })]);
    });

    it('does not hand a stranded draft to an owner of somebody else', async () => {
        const { capture, rows } = setUp();
        const { skillId } = await capture.start(OMAR, { runId: RUN });
        rows.get(skillId!)!.contentHash = STRANDED_MARK;

        const request = { runId: RUN, ownerType: 'agent' as const, ownerId: STRANGER };
        await expect(capture.start(OMAR, request)).rejects.toThrow(NotFoundException);
        expect(rows.get(skillId!)).toMatchObject({ ownerId: AGENT, contentHash: STRANDED_MARK });
    });

    it('leaves a stranded draft alone that somebody else took over a moment earlier', async () => {
        const { capture, dispatch, rows, service } = setUp();
        const { skillId } = await capture.start(OMAR, { runId: RUN });
        rows.get(skillId!)!.contentHash = STRANDED_MARK;
        jest.spyOn(service, 'restartRunDraft').mockImplementationOnce(async () => {
            rows.delete(skillId!);
            return null;
        });

        const again = await capture.start(OMAR, { runId: RUN, title: 'Our refund rules' });

        expect(again).toMatchObject({ state: 'none', skillId: null });
        expect(dispatch).toHaveBeenCalledTimes(1);
    });

    it('lets a run read the Skill only after a person accepts the written draft', async () => {
        const { capture, draft, rows } = setUp();
        const { skillId } = await capture.start(OMAR, { runId: RUN });
        await expect(capture.accept(OMAR, skillId!)).rejects.toMatchObject({
            response: { code: 'stillDrafting' },
        });

        await draft(skillId!);
        await capture.accept(OMAR, skillId!);

        expect(rows.get(skillId!)!.reviewState).toBeNull();
        await expect(capture.accept(OMAR, skillId!)).rejects.toMatchObject({
            response: { code: 'notProposed' },
        });
        await expect(capture.statusOf(OMAR, RUN)).resolves.toMatchObject({ state: 'accepted' });
    });
});
