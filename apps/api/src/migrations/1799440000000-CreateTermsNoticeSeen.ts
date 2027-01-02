import { MigrationInterface, QueryRunner, Table } from 'typeorm';

const TABLE = 'terms_notice_seen';

/**
 * `terms_notice_seen`: when each person first saw the notice about a new version of a legal document.
 *
 * Entity: `packages/agent/src/entities/terms-notice-seen.entity.ts`. Additive: a new table and nothing else. It
 * starts empty, and stays empty on an installation that announces nothing. The three key columns are what keeps
 * the first date. Dropping the table starts everybody's time again.
 */
export class CreateTermsNoticeSeen1799440000000 implements MigrationInterface {
    name = 'CreateTermsNoticeSeen1799440000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        if (await queryRunner.hasTable(TABLE)) return;
        const driver = String(queryRunner.connection.options.type);
        const isMysql = driver === 'mysql' || driver === 'mariadb';
        // MySQL has no uuid type, and its `timestamp` drops the milliseconds.
        const uuid = isMysql ? { type: 'varchar', length: '36' } : { type: 'uuid' };
        const moment = isMysql ? { type: 'datetime', precision: 6 } : { type: 'timestamp' };
        await queryRunner.createTable(
            new Table({
                name: TABLE,
                columns: [
                    { name: 'userId', ...uuid, isPrimary: true },
                    { name: 'documentId', type: 'varchar', length: '255', isPrimary: true },
                    { name: 'version', type: 'varchar', length: '64', isPrimary: true },
                    { name: 'firstSeenAt', ...moment },
                ],
                foreignKeys: [
                    {
                        name: 'fk_terms_notice_seen_user',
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
