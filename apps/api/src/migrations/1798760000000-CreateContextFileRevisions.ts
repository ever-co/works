import { MigrationInterface, QueryRunner, Table } from 'typeorm';

const TABLE = 'context_file_revisions';

/**
 * `context_file_revisions`: the texts an Agent's instruction files had, with their author and time,
 * so a person can go back to an earlier one (AW-07, FR-38 and FR-39).
 *
 * Entity: `packages/agent/src/entities/context-file-revision.entity.ts`. Additive: a new table and
 * nothing else. It starts empty; the text a file has today gets its row at the next save.
 *
 * The two times are epoch milliseconds, the same on every database, because several versions can
 * be written within one second and the list is ordered by them.
 */
export class CreateContextFileRevisions1798760000000 implements MigrationInterface {
    name = 'CreateContextFileRevisions1798760000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        if (await queryRunner.hasTable(TABLE)) return;
        const isPostgres = queryRunner.connection.options.type === 'postgres';
        const id = isPostgres ? { type: 'uuid' } : { type: 'varchar', length: '36' };

        await queryRunner.createTable(
            new Table({
                name: TABLE,
                columns: [
                    {
                        name: 'id',
                        ...id,
                        isPrimary: true,
                        default: isPostgres ? 'uuid_generate_v4()' : undefined,
                    },
                    { name: 'userId', ...id },
                    { name: 'tenantId', ...id, isNullable: true },
                    { name: 'organizationId', ...id, isNullable: true },
                    { name: 'targetType', type: 'varchar', length: '16' },
                    { name: 'targetId', ...id },
                    { name: 'agentId', ...id, isNullable: true },
                    { name: 'fileKey', type: 'varchar', length: '32' },
                    { name: 'body', type: 'text' },
                    { name: 'characters', type: 'int', default: 0 },
                    { name: 'contentHash', type: 'varchar', length: '64' },
                    { name: 'authorKind', type: 'varchar', length: '8' },
                    { name: 'authorUserId', ...id, isNullable: true },
                    { name: 'authorAgentId', ...id, isNullable: true },
                    { name: 'startedAt', type: 'bigint' },
                    { name: 'savedAt', type: 'bigint' },
                ],
                indices: [
                    {
                        name: 'idx_context_file_revisions_target',
                        columnNames: ['targetType', 'targetId', 'fileKey', 'savedAt'],
                    },
                    { name: 'idx_context_file_revisions_user', columnNames: ['userId'] },
                    { name: 'idx_context_file_revisions_agent', columnNames: ['agentId'] },
                ],
                foreignKeys: [
                    {
                        name: 'fk_context_file_revisions_user',
                        columnNames: ['userId'],
                        referencedTableName: 'users',
                        referencedColumnNames: ['id'],
                        onDelete: 'CASCADE',
                    },
                    {
                        name: 'fk_context_file_revisions_agent',
                        columnNames: ['agentId'],
                        referencedTableName: 'agents',
                        referencedColumnNames: ['id'],
                        onDelete: 'CASCADE',
                    },
                ],
            }),
            true,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.dropTable(TABLE, true);
    }
}
