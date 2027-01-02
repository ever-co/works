import { DataSource, MigrationExecutor, QueryRunner } from 'typeorm';

type RevertOptions = Parameters<DataSource['undoLastMigration']>[0];

interface ForeignKeyProblem {
    table: string;
}

const SQLITE_TYPES: ReadonlySet<string> = new Set(['better-sqlite3', 'sqlite']);

/**
 * The data source of the `typeorm` command (`typeorm.config.ts`).
 *
 * On SQLite, TypeORM's `migration:revert` opens its transaction before it switches
 * foreign keys off, and SQLite ignores that switch inside a transaction. A `down` that
 * rebuilds a table others point at (`addColumn`, `dropColumn` and `changeColumn` all
 * rebuild it there) then deletes every row that points at it. This revert switches the
 * keys off first, as `migration:run` does, and keeps the result only when it leaves no
 * new row pointing at a row that no longer exists. Other databases revert as before.
 */
export class MigrationDataSource extends DataSource {
    override async undoLastMigration(options?: RevertOptions): Promise<void> {
        const isSqlite = SQLITE_TYPES.has(this.options.type);
        const usesTransaction = options?.transaction !== 'none';
        const needsForeignKeysOff = isSqlite && usesTransaction;
        if (!needsForeignKeysOff) {
            return super.undoLastMigration(options);
        }
        await revertWithForeignKeysOff(this, options?.fake ?? false);
    }
}

async function revertWithForeignKeysOff(dataSource: DataSource, fake: boolean): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.beforeMigration();
    try {
        await queryRunner.startTransaction();
        try {
            const danglingBefore = await countDanglingReferences(queryRunner);
            const executor = new MigrationExecutor(dataSource, queryRunner);
            executor.transaction = 'all';
            executor.fake = fake;
            await executor.undoLastMigration();
            await assertNoNewDanglingReferences(queryRunner, danglingBefore);
            await queryRunner.commitTransaction();
        } catch (error) {
            await queryRunner.rollbackTransaction();
            throw error;
        }
    } finally {
        await queryRunner.afterMigration();
        await queryRunner.release();
    }
}

/** Rows whose foreign key points at nothing, per table. */
async function countDanglingReferences(queryRunner: QueryRunner): Promise<Map<string, number>> {
    const problems: ForeignKeyProblem[] = await queryRunner.query('PRAGMA foreign_key_check');
    const counts = new Map<string, number>();
    for (const problem of problems) {
        const counted = counts.get(problem.table) ?? 0;
        counts.set(problem.table, counted + 1);
    }
    return counts;
}

/** Rows that pointed at nothing before the revert are the database's own business, not this revert's. */
async function assertNoNewDanglingReferences(
    queryRunner: QueryRunner,
    before: Map<string, number>,
): Promise<void> {
    const after = await countDanglingReferences(queryRunner);
    const tables: string[] = [];
    let addedRows = 0;
    for (const [table, count] of after) {
        const added = count - (before.get(table) ?? 0);
        if (added > 0) {
            tables.push(table);
            addedRows += added;
        }
    }
    if (tables.length === 0) {
        return;
    }
    tables.sort();
    throw new Error(
        `The revert would leave ${addedRows} row(s) in ${tables.join(', ')} pointing at rows that no longer exist, so nothing was changed. Remove or re-link those rows, or revert the migrations that created those tables if they are newer, then try again.`,
    );
}
