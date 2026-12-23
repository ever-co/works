import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * `users.locale`: the language the person uses the web app in ("de", "ar"), so the
 * e-mails sent to them are written in it. NULL on every existing row: the e-mail
 * stays in English until the person signs in again from the web app.
 *
 * Additive and idempotent (guarded); `down` drops the column.
 */
export class AddUserLocale1798530000000 implements MigrationInterface {
    name = 'AddUserLocale1798530000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable('users');
        if (!table || table.findColumnByName('locale')) return;
        await queryRunner.addColumn(
            'users',
            new TableColumn({
                name: 'locale',
                type: 'varchar',
                length: '16',
                isNullable: true,
            }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable('users');
        if (table?.findColumnByName('locale')) {
            await queryRunner.dropColumn('users', 'locale');
        }
    }
}
