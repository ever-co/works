import type { DataSource } from 'typeorm';
import { FeedbackStore, invite } from './feedback';
import type { FeedbackWrite } from './feedback-access';
import { WorkSiFeedback } from '../entities/work-si-feedback.entity';

// The management suite exercises the real authority rows. These tests cover the signed report itself.
jest.mock('./feedback-access', () => ({ checkFeedbackWrite: jest.fn() }));

const actor = 'member-a';
const scope: FeedbackWrite = {
    binding: 'directory-a',
    release: 'first',
    key: 'synthetic',
    actor,
    ownerId: actor,
    tenantId: null,
    organizationId: null,
    workId: 'work',
    revision: 1,
    membership: null,
};
const report = () => ({ ticket: invite(scope, actor, 'work', ['clock']), reason: 'incorrect' });
function fixture() {
    const repo = { insert: jest.fn(), find: jest.fn(), update: jest.fn() };
    const manager = { getRepository: jest.fn().mockReturnValue(repo) };
    const db = {
        ...manager,
        transaction: (write: (value: typeof manager) => Promise<void>) => write(manager),
    };
    return { store: new FeedbackStore(db as unknown as DataSource), repo, db };
}
it.each([{ binding: 'directory-b' }, { release: 'second' }, { key: 'new-key' }])(
    'refuses tickets outside their issuing scope %p',
    async (patch) => {
        const { store, repo } = fixture();
        await expect(store.submit({ ...scope, ...patch }, report())).rejects.toMatchObject({
            status: 400,
        });
        expect(repo.insert).not.toHaveBeenCalled();
    },
);
it('refuses a replay by a different member and a relabeled target', async () => {
    const { store, repo } = fixture();
    const item = report();
    await expect(store.submit({ ...scope, actor: 'member-b' }, item)).rejects.toMatchObject({
        status: 400,
    });
    item.ticket.target = 'global';
    await expect(store.submit(scope, item)).rejects.toMatchObject({ status: 400 });
    expect(repo.insert).not.toHaveBeenCalled();
});
it('rejects expired tickets including the exact deadline', async () => {
    const { store, repo } = fixture();
    const item = report();
    const time = jest.spyOn(Date, 'now').mockReturnValue(item.ticket.expiresAt);
    try {
        await expect(store.submit(scope, item)).rejects.toMatchObject({ status: 400 });
    } finally {
        time.mockRestore();
    }
    expect(repo.insert).not.toHaveBeenCalled();
});
it('rechecks the exact expiry after waiting for the authority rows', async () => {
    const { store, repo } = fixture();
    const item = report();
    const time = jest
        .spyOn(Date, 'now')
        .mockReturnValueOnce(item.ticket.expiresAt - 1)
        .mockReturnValue(item.ticket.expiresAt);
    try {
        await expect(store.submit(scope, item)).rejects.toMatchObject({ status: 400 });
    } finally {
        time.mockRestore();
    }
    expect(repo.insert).not.toHaveBeenCalled();
});
it('writes only to the feedback repository, never a training or approval table', async () => {
    const { store, repo, db } = fixture();
    const item = report();
    await store.submit(scope, item);
    const row = repo.insert.mock.calls[0][0];
    const stored = JSON.stringify(row);
    for (const text of [actor, scope.binding, item.ticket.mac, item.ticket.nonce])
        expect(stored).not.toContain(text);
    repo.find.mockResolvedValue([row]);
    expect(await store.pending(scope)).toEqual([
        { id: row.id, target: 'work', sources: ['clock'], reason: 'incorrect' },
    ]);
    repo.update.mockResolvedValue({ affected: 1 });
    await store.resolve(scope, { id: row.id, decision: 'dismissed' });
    expect(repo.update).toHaveBeenCalledWith(
        { id: row.id, state: 'pending', queue: row.queue },
        { state: 'dismissed' },
    );
    expect(db.getRepository.mock.calls).toEqual([
        [WorkSiFeedback],
        [WorkSiFeedback],
        [WorkSiFeedback],
    ]);
    row.report = row.report.replace('clock', 'tampered');
    await expect(store.pending(scope)).rejects.toMatchObject({ status: 503 });
});
