import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'skills';
const COLUMN: TableColumnOptions = {
    name: 'sourceContentHash',
    type: 'varchar',
    length: '64',
    isNullable: true,
};

/**
 * The hash of what the catalog wrote into an installed Skill, on `skills`.
 *
 * Entity: `packages/agent/src/entities/skill.entity.ts`. Rule:
 * `packages/agent/src/skills/catalog-update.ts`.
 *
 * `contentHash` follows every edit, so it can't say whether the person changed the Skill after they
 * installed it. An update from the catalog replaces the text and has to say so first.
 *
 * `NULL` on every existing row and on a Skill that did not come from a catalog: whether it was
 * changed is not known. No backfill and no index: a nullable column without a default is added
 * without rewriting the table, and it is only read together with its row.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddSkillSourceContentHash1798950000000 implements MigrationInterface {
    name = 'AddSkillSourceContentHash1798950000000';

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
