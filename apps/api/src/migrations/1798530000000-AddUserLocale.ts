import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `users.locale`: the language the person uses the web app in ("de", "ar"), so the
 * e-mails sent to them are written in it. NULL on every existing row: the e-mail
 * stays in English until the person signs in again from the web app.
 *
 * Additive and idempotent (guarded); `down` drops the column.
 *
 * A plain ALTER on every database: `addColumn` and `dropColumn` rebuild the whole
 * table on SQLite, and `migration:revert` does that with foreign keys still on, so
 * dropping the old `users` table deleted every row that points at a person.
 */
export class AddUserLocale1798530000000 implements MigrationInterface {
    name = 'AddUserLocale1798530000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable('users');
        if (!table || table.findColumnByName('locale')) return;
        const { users, locale } = quotedNames(queryRunner);
        await queryRunner.query(`ALTER TABLE ${users} ADD COLUMN ${locale} varchar(16) NULL`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable('users');
        if (!table?.findColumnByName('locale')) return;
        const { users, locale } = quotedNames(queryRunner);
        await queryRunner.query(`ALTER TABLE ${users} DROP COLUMN ${locale}`);
    }
}

/** `"users"` on PostgreSQL and SQLite, `` `users` `` on MySQL. */
function quotedNames(queryRunner: QueryRunner): { users: string; locale: string } {
    const { driver } = queryRunner.connection;
    return { users: driver.escape('users'), locale: driver.escape('locale') };
}
