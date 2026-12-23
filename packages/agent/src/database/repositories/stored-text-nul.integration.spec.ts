import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { AgentRunLog } from '../../entities/agent-run-log.entity';
import { AgentRunLogRepository } from './agent-run-log.repository';

/**
 * A text a model or a computer wrote can carry a NUL character. PostgreSQL
 * refuses it in a text column, so the whole write failed and the text was
 * lost. Each repository stores the text without it.
 */
describe.each(agentTestDatabaseEngines())(
    'texts stored without the NUL character ($name)',
    ({ options }) => {
        const RUN_ID = '7a1c3e52-4b8d-4f06-9e2a-5d7b1c0f3a91';

        let dataSource: DataSource;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        it('stores a run log line without it', async () => {
            const rows = dataSource.getRepository(AgentRunLog);
            const logs = new AgentRunLogRepository(rows);

            const row = await logs.append({
                runId: RUN_ID,
                level: 'INFO',
                step: 'assistant-message',
                message: 'Read the changelog:\u0000 three entries added.',
            });

            const stored = await rows.findOneByOrFail({ id: row.id });
            expect(stored.message).toBe('Read the changelog: three entries added.');
        });
    },
);
