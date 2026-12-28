import {
    MigrationInterface,
    QueryRunner,
    TableColumn,
    TableIndex,
    type TableColumnOptions,
} from 'typeorm';

const TABLE = 'agent_action_proposals';

const COLUMNS: readonly TableColumnOptions[] = [
    { name: 'category', type: 'varchar', length: '24', isNullable: true },
    { name: 'railId', type: 'varchar', length: '24', isNullable: true },
    { name: 'rung', type: 'varchar', length: '8', isNullable: true },
    { name: 'payloadDigest', type: 'varchar', length: '64', isNullable: true },
    {
        name: 'executionState',
        type: 'varchar',
        length: '16',
        isNullable: false,
        default: "'not_required'",
    },
    { name: 'executedAt', type: 'timestamp', isNullable: true },
    { name: 'executionError', type: 'text', isNullable: true },
    { name: 'expiresAt', type: 'timestamp', isNullable: true },
    { name: 'remindedAt', type: 'timestamp', isNullable: true },
    { name: 'staleReason', type: 'varchar', length: '120', isNullable: true },
];

const INDEX = new TableIndex({
    name: 'idx_agent_action_proposals_execution',
    columnNames: ['executionState', 'expiresAt'],
});

/**
 * AW-24 T24: an action the trust ladder stopped is kept with its decision and carried out once
 * after the approval.
 *
 * Entity: `packages/agent/src/entities/agent-action-proposal.entity.ts`.
 *
 * Every existing row reads `not_required`, so its decision stays the record it was. The index is a
 * plain one where the plan names a partial one, because MySQL has none.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddHeldActionExecution1799421000000 implements MigrationInterface {
    name = 'AddHeldActionExecution1799421000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const column of COLUMNS) {
            const table = await queryRunner.getTable(TABLE);
            if (!table || table.findColumnByName(column.name)) continue;
            await queryRunner.addColumn(TABLE, new TableColumn(column));
        }
        const table = await queryRunner.getTable(TABLE);
        const hasIndex = table?.indices.some((index) => index.name === INDEX.name) ?? true;
        if (!hasIndex) await queryRunner.createIndex(TABLE, INDEX);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        const index = table?.indices.find((candidate) => candidate.name === INDEX.name);
        if (index) await queryRunner.dropIndex(TABLE, index);
        for (const column of [...COLUMNS].reverse()) {
            const current = await queryRunner.getTable(TABLE);
            const existing = current?.findColumnByName(column.name);
            if (existing) await queryRunner.dropColumn(TABLE, existing);
        }
    }
}
