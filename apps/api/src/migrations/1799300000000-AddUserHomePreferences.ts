import { MigrationInterface, QueryRunner, Table } from 'typeorm';

const TABLE = 'user_home_preferences';

/**
 * `user_home_preferences` (AW-19): which blocks of Home each person has hidden.
 *
 * Entity: `packages/agent/src/entities/user-home-preference.entity.ts`. Additive: a new table and nothing else. It
 * starts empty, which reads as "everything is shown". Dropping it only brings the hidden blocks back.
 */
export class AddUserHomePreferences1799300000000 implements MigrationInterface {
    name = 'AddUserHomePreferences1799300000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        if (await queryRunner.hasTable(TABLE)) return;
        const driver = String(queryRunner.connection.options.type);
        const isMysql = driver === 'mysql' || driver === 'mariadb';
        // MySQL has no uuid type, and its `timestamp` drops the milliseconds.
        const uuid = isMysql ? { type: 'varchar', length: '36' } : { type: 'uuid' };
        const moment = isMysql ? { type: 'datetime', precision: 6 } : { type: 'timestamp' };
        const now = isMysql ? 'CURRENT_TIMESTAMP(6)' : 'CURRENT_TIMESTAMP';
        await queryRunner.createTable(
            new Table({
                name: TABLE,
                columns: [
                    { name: 'userId', ...uuid, isPrimary: true },
                    { name: 'hiddenBlocks', type: 'text', isNullable: true },
                    { name: 'updatedAt', ...moment, default: now },
                ],
                foreignKeys: [
                    {
                        name: 'fk_user_home_preferences_user',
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
