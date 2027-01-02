import { ImportedChatWriter } from './imported-chat-writer';

function rowsOf(taskId: string, count: number) {
    return Array.from({ length: count }, (_, n) => ({
        taskId,
        body: `${taskId} message ${n + 1}`,
    }));
}

function bodiesOf(calls: unknown[][]): string[][] {
    return calls.map(([rows]) => (rows as Array<{ body: string }>).map((row) => row.body));
}

describe('ImportedChatWriter', () => {
    it('writes the messages of many Tasks in groups, in their order, and counts them per Task', async () => {
        const repository = { insertMany: jest.fn(async (rows: unknown[]) => rows.length) };
        const writer = new ImportedChatWriter(repository, 4);

        await writer.add('t-1', rowsOf('t-1', 3));
        await writer.add('t-2', rowsOf('t-2', 3));
        expect(repository.insertMany).toHaveBeenCalledTimes(1);
        await writer.add('t-3', rowsOf('t-3', 3));
        await writer.flush();

        expect(bodiesOf(repository.insertMany.mock.calls)).toEqual([
            ['t-1 message 1', 't-1 message 2', 't-1 message 3', 't-2 message 1'],
            ['t-2 message 2', 't-2 message 3', 't-3 message 1', 't-3 message 2'],
            ['t-3 message 3'],
        ]);
        expect([
            writer.writtenFor('t-1'),
            writer.writtenFor('t-2'),
            writer.writtenFor('t-3'),
        ]).toEqual([3, 3, 3]);
        expect(writer.notWritten).toEqual({ count: 0, reason: undefined });
    });

    it('writes a failed group one by one, so one bad message loses only itself', async () => {
        const repository = {
            insertMany: jest.fn(async (rows: Array<{ body: string }>) => {
                if (rows.some((row) => row.body === 't-2 message 1')) {
                    throw new Error('value too long');
                }
                return rows.length;
            }),
        };
        const writer = new ImportedChatWriter(repository, 4);

        await writer.add('t-1', rowsOf('t-1', 2));
        await writer.add('t-2', rowsOf('t-2', 2));
        await writer.flush();

        expect(bodiesOf(repository.insertMany.mock.calls).slice(1)).toEqual([
            ['t-1 message 1'],
            ['t-1 message 2'],
            ['t-2 message 1'],
            ['t-2 message 2'],
        ]);
        expect(writer.writtenFor('t-1')).toBe(2);
        expect(writer.writtenFor('t-2')).toBe(1);
        expect(writer.notWritten).toEqual({ count: 1, reason: 'value too long' });
    });

    it('counts nothing for a Task whose messages were never added, and writes nothing on an empty flush', async () => {
        const repository = { insertMany: jest.fn(async (rows: unknown[]) => rows.length) };
        const writer = new ImportedChatWriter(repository);

        await writer.flush();

        expect(repository.insertMany).not.toHaveBeenCalled();
        expect(writer.writtenFor('t-9')).toBe(0);
    });
});
