import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

const TABLE = 'agents';
const COLUMN = 'templateSlug';

/**
 * The ready-made Agent an Agent was made from, so a step of a Task workflow finds the
 * person's own Agent for it.
 *
 * Entity: `packages/agent/src/entities/agent.entity.ts`.
 *
 * `NULL` on every existing row: where an old Agent came from can only be guessed. No index:
 * it is only looked for among one person's Agents, which have their own.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddAgentTemplateSlug1799400000000 implements MigrationInterface {
    name = 'AddAgentTemplateSlug1799400000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table || table.findColumnByName(COLUMN)) return;
        await queryRunner.addColumn(
            TABLE,
            new TableColumn({ name: COLUMN, type: 'varchar', length: '100', isNullable: true }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        const existing = table?.findColumnByName(COLUMN);
        if (!existing) return;
        await queryRunner.dropColumn(TABLE, existing);
    }
}
