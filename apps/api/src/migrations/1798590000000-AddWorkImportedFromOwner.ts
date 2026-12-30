import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'works';
const COLUMN: TableColumnOptions = {
    name: 'importedFromOwner',
    type: 'varchar',
    length: '255',
    isNullable: true,
};

/**
 * The owner named in the account file an import made a Work from, on `works`.
 *
 * Entity: `packages/agent/src/entities/work.entity.ts`. Rule:
 * `packages/agent/src/account-transfer/imported-work.ts`.
 *
 * An import that creates a Work's data repository under the person's new Git login also moves
 * the Work to that login, and the next import of the same file looks the Work up by the owner
 * in the file: without this record it made the Work a second time. It also tells a Work whose
 * imported content never arrived from one in use.
 *
 * `NULL` on every existing row: none was made by an import that recorded it. No backfill and no
 * index: a nullable column without a default is added without rewriting the table, and only the
 * import reads it, together with the person and the short name.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddWorkImportedFromOwner1798590000000 implements MigrationInterface {
    name = 'AddWorkImportedFromOwner1798590000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table || table.findColumnByName(COLUMN.name)) return;
        await queryRunner.addColumn(TABLE, new TableColumn(COLUMN));
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        const existing = table?.findColumnByName(COLUMN.name);
        if (existing) {
            await queryRunner.dropColumn(TABLE, existing);
        }
    }
}
