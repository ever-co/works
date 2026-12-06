import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'works';
const COLUMNS: readonly TableColumnOptions[] = [
    { name: 'websiteRepositoryFullName', type: 'varchar', length: '255', isNullable: true },
    { name: 'websiteRepositoryId', type: 'varchar', length: '32', isNullable: true },
];

/**
 * The website repository a Work made for itself — `works.websiteRepositoryFullName` and
 * `works.websiteRepositoryId`.
 *
 * Entity: `packages/agent/src/entities/work.entity.ts`. Rule:
 * `packages/agent/src/works/website-repository-ownership.ts`.
 *
 * ## Why
 *
 * A Work's website repository is named after its slug (`<slug>-website`), and a slug is unique
 * per account only. Managed storage keeps every account's repositories in ONE GitHub org, which
 * dev, stage, prod and demo share, and works there with the platform's own token. Two Works of
 * two accounts with the same slug therefore resolved to the same website repository: creating
 * the second one reused the first one's repository, and deleting either Work deleted it.
 *
 * The Work delete now removes a website repository only when this Work recorded creating it
 * (its GitHub id, from the create response) and GitHub still answers that id under that name.
 * Nothing recorded that before, and `sourceRepository` (where a managed Work keeps its data
 * repository's id) exists only for managed, imported and linked Works, so the record gets its
 * own two columns, which every kind of Work can carry.
 *
 * ## Two nullable columns, no index, no backfill
 *
 * `NULL` on every existing row means "no record of creating it", which is the truth: the
 * platform cannot tell today whether an existing website repository was made by this Work or by
 * another one with the same name, so it is never deleted by the Work delete (it is kept, and the
 * delete says so). No index: both are read off a Work already loaded by id, and the lookup of
 * other Works naming a repository narrows on `owner` / `sourceRepository` first.
 *
 * Forward-only with a guard so a partially applied database converges; portable `TableColumn`
 * DDL (better-sqlite3 in e2e/CI, the production database). `down()` drops exactly what `up()`
 * added.
 */
export class AddWorkWebsiteRepositoryOwnership1798350000000 implements MigrationInterface {
    name = 'AddWorkWebsiteRepositoryOwnership1798350000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const column of COLUMNS) {
            // Re-read each time: `addColumn` changes the table.
            const table = await queryRunner.getTable(TABLE);
            // Ordering safety: a database that has not created `works` yet has nothing to extend.
            if (!table || table.findColumnByName(column.name)) continue;
            await queryRunner.addColumn(TABLE, new TableColumn(column));
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        for (const column of [...COLUMNS].reverse()) {
            const table = await queryRunner.getTable(TABLE);
            const existing = table?.findColumnByName(column.name);
            if (existing) {
                await queryRunner.dropColumn(TABLE, existing);
            }
        }
    }
}
