import { DataSource, Table } from 'typeorm';
import { AddEmailMessageReplyTo1799430000000 } from '../1799430000000-AddEmailMessageReplyTo';

/** `email_messages.replyToAddresses`, against a real in-memory database. */
describe('AddEmailMessageReplyTo1799430000000', () => {
    let dataSource: DataSource;
    const migration = new AddEmailMessageReplyTo1799430000000();

    const columnNames = async (): Promise<string[]> => {
        const columns = await dataSource.query(`PRAGMA table_info("email_messages")`);
        return columns.map(({ name }: { name: string }) => name);
    };

    async function run(step: 'up' | 'down'): Promise<void> {
        const runner = dataSource.createQueryRunner();
        await migration[step](runner);
        await runner.release();
    }

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [],
            synchronize: false,
        });
        await dataSource.initialize();
        const runner = dataSource.createQueryRunner();
        await runner.createTable(
            new Table({
                name: 'email_messages',
                columns: [
                    { name: 'id', type: 'uuid', isPrimary: true },
                    { name: 'subject', type: 'varchar', length: '998' },
                ],
            }),
        );
        await runner.query(`INSERT INTO email_messages (id, subject) VALUES ('m-1', 'Hello')`);
        await runner.release();
    });

    afterEach(() => dataSource.destroy());

    it('adds the column once and leaves the rows as they were', async () => {
        await run('up');
        await run('up');

        expect(await columnNames()).toEqual(['id', 'subject', 'replyToAddresses']);
        expect(await dataSource.query(`SELECT * FROM email_messages`)).toEqual([
            { id: 'm-1', subject: 'Hello', replyToAddresses: null },
        ]);
    });

    it('goes back and forward again', async () => {
        await run('up');
        await run('down');
        await run('down');
        expect(await columnNames()).toEqual(['id', 'subject']);

        await run('up');
        expect(await columnNames()).toContain('replyToAddresses');
    });
});
