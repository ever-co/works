import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

const TABLE = 'email_messages';
const COLUMN = 'replyToAddresses';

/**
 * Where the sender of an inbound email wants answers to go (`Reply-To`), as a JSON list in `text`
 * like the address lists next to it.
 *
 * No backfill: NULL means that the message named nowhere, and an answer goes to its sender as before.
 */
export class AddEmailMessageReplyTo1799430000000 implements MigrationInterface {
    name = 'AddEmailMessageReplyTo1799430000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table || table.findColumnByName(COLUMN)) return;
        await queryRunner.addColumn(
            TABLE,
            new TableColumn({ name: COLUMN, type: 'text', isNullable: true }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table?.findColumnByName(COLUMN)) return;
        await queryRunner.dropColumn(TABLE, COLUMN);
    }
}
