import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLES = [
    'agent_attachments',
    'task_attachments',
    'mission_attachments',
    'work_proposal_attachments',
] as const;
const COLUMN: TableColumnOptions = {
    name: 'filename',
    type: 'varchar',
    length: '512',
    isNullable: true,
};

/**
 * The name a file was attached under, on the attachments of Agents, Tasks, Missions and Ideas.
 *
 * Entities: `packages/agent/src/entities/{agent,task,mission,work-proposal}-attachment.entity.ts`.
 *
 * Equal files are stored once, under the name they first came with. An attachment row held only
 * the id of the upload, so a file attached as `notes.txt` could not say so.
 *
 * `NULL` on every existing row means "no name was kept". No backfill: which name a person used
 * back then is stored nowhere. No index: the column is read with rows already found by parent.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddAttachmentFilenames1798570000000 implements MigrationInterface {
    name = 'AddAttachmentFilenames1798570000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const tableName of TABLES) {
            const table = await queryRunner.getTable(tableName);
            if (!table || table.findColumnByName(COLUMN.name)) continue;
            await queryRunner.addColumn(tableName, new TableColumn(COLUMN));
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        for (const tableName of [...TABLES].reverse()) {
            const table = await queryRunner.getTable(tableName);
            const existing = table?.findColumnByName(COLUMN.name);
            if (existing) {
                await queryRunner.dropColumn(tableName, existing);
            }
        }
    }
}
