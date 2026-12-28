import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'task_watchers';
const COLUMN: TableColumnOptions = {
    name: 'selfAdded',
    type: 'boolean',
    isNullable: false,
    default: false,
};

/**
 * Whether a watcher put themselves on the Task (the Watch button) or somebody else added them.
 *
 * Entity: `packages/agent/src/entities/task-watcher.entity.ts`.
 *
 * A watcher somebody added may read the Task at any visibility. Watching by oneself must not give
 * that right: a person could then keep reading a Task its owner made private afterwards.
 *
 * `false` on every existing row: until now only an integration could add a watcher, so each of them
 * was added by somebody else and keeps what it has.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddTaskWatcherSelfAdded1798820000000 implements MigrationInterface {
    name = 'AddTaskWatcherSelfAdded1798820000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table || table.findColumnByName(COLUMN.name)) return;
        await queryRunner.addColumn(table, new TableColumn(COLUMN));
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        const existing = table?.findColumnByName(COLUMN.name);
        if (!table || !existing) return;
        await queryRunner.dropColumn(table, existing);
    }
}
