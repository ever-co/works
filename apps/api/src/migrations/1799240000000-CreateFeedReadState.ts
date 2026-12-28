import { MigrationInterface, QueryRunner, Table } from 'typeorm';

const TABLE = 'feed_read_state';

/**
 * `feed_read_state` (AW-04): how far each person has seen the Live Feed of each scope.
 *
 * Entity: `packages/agent/src/entities/feed-read-state.entity.ts`. Additive: a new table and nothing else. It starts
 * empty, which reads as "never opened the feed", so nobody's existing history turns into thousands of new entries.
 *
 * The unique index leads with `userId`, so it also serves the foreign key. Dropping the table only loses how far
 * people had read.
 */
export class CreateFeedReadState1799240000000 implements MigrationInterface {
    name = 'CreateFeedReadState1799240000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        if (await queryRunner.hasTable(TABLE)) return;
        const driver = String(queryRunner.connection.options.type);
        const isPostgres = driver === 'postgres';
        const isMysql = driver === 'mysql' || driver === 'mariadb';
        // MySQL has no uuid type, and its `timestamp` drops the milliseconds.
        const uuid = isMysql ? { type: 'varchar', length: '36' } : { type: 'uuid' };
        const moment = isMysql ? { type: 'datetime', precision: 6 } : { type: 'timestamp' };
        const now = isMysql ? 'CURRENT_TIMESTAMP(6)' : 'CURRENT_TIMESTAMP';
        await queryRunner.createTable(
            new Table({
                name: TABLE,
                columns: [
                    {
                        name: 'id',
                        ...uuid,
                        isPrimary: true,
                        generationStrategy: 'uuid',
                        default: isPostgres ? 'uuid_generate_v4()' : undefined,
                    },
                    { name: 'userId', ...uuid },
                    { name: 'tenantId', ...uuid, isNullable: true },
                    { name: 'organizationId', ...uuid, isNullable: true },
                    { name: 'scopeKey', type: 'varchar', length: '64' },
                    { name: 'lastSeenAt', ...moment },
                    { name: 'lastSeenKey', type: 'varchar', length: '32' },
                    { name: 'lastSeenActivityId', ...uuid },
                    { name: 'lastVisitedAt', ...moment },
                    { name: 'awaySummaryDismissedAt', ...moment, isNullable: true },
                    { name: 'createdAt', ...moment, default: now },
                    { name: 'updatedAt', ...moment, default: now },
                ],
                indices: [
                    {
                        name: 'uq_feed_read_state_user_scope',
                        columnNames: ['userId', 'scopeKey'],
                        isUnique: true,
                    },
                ],
                foreignKeys: [
                    {
                        name: 'fk_feed_read_state_user',
                        columnNames: ['userId'],
                        referencedTableName: 'users',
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
