import { Injectable, Logger, Optional } from '@nestjs/common';
import pMap from 'p-map';
import { format } from 'date-fns';
import type { ItemData, ItemRelation, MutableItemData } from '@ever-works/contracts';
import { GitFacadeService } from '../facades/git.facade';
import { Work } from '../entities/work.entity';
import { User } from '../entities/user.entity';
import { DataRepository } from '../generators/data-generator/data-repository';
import { config as appConfig } from '../config';
import { ItemImportService } from './item-import.service';
import { ImportIdentities } from './item-import-identity';
import { PullRequestGateService } from '../policy/pull-request-gate.service';
import type {
    ImportDuplicateStrategy,
    ImportResult,
    ImportRowData,
    ImportRowValidation,
} from './item-import-export.types';

/**
 * Concurrency cap for the per-row YAML write step.
 *
 * **Bounded for two reasons:**
 *   1. The downstream `DataRepository` writes touch the same on-disk
 *      git working tree — high concurrency thrashes the fs cache and
 *      can race on intermediate index updates. 5 is empirically the
 *      sweet spot between throughput and write-contention noise.
 *   2. Each write may resolve images / brand logos via inline URL
 *     validation; uncapped parallelism would fan out hundreds of
 *     simultaneous network probes per import batch.
 *
 * Don't push past ~10 without re-measuring. The whole bulk-write is
 * still bounded above by `MAX_IMPORT_ROWS_CEILING` (currently 2000)
 * so even at low concurrency, worst-case wall-time stays in the
 * "minutes, not hours" bucket.
 */
const WRITE_CONCURRENCY = 5;

export interface ExecuteImportInput {
    rows: ReadonlyArray<ImportRowValidation>;
    duplicate_strategy: ImportDuplicateStrategy;
    /**
     * Status to apply to rows that don't specify one. Currently informational
     * — the column contract has no `status` field yet — but kept on the DTO
     * so the wizard can collect it and Phase 4 can wire it up. Defaults to
     * `'pending'` at the controller layer.
     */
    default_status?: string;
}

export interface ExecuteImportResult extends ImportResult {
    pr_url?: string;
    pr_number?: number;
    direct_commit?: boolean;
    /**
     * Quality gates (audit W3 M3) — set when the rows were written, committed
     * and pushed but the Work's checks policy withheld the pull request.
     * Absent on every other path, so a caller that ignores it sees exactly
     * the pre-gate result shape.
     */
    pr_withheld_reason?: string;
}

/** What writing the rows of an import into a checkout did. */
type ImportWrite = {
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    errors: { rowIndex: number; message: string }[];
};

/**
 * Bulk-write side of EW-533 Phase 3. Reuses the same git primitives as
 * `ItemSubmissionService.submitItem` — clone/pull → switch branch → write
 * YAMLs with `p-map` concurrency → single commit + push → optional PR.
 *
 * The validated rows come from Phase 2's `/import-items/validate`. Phase 3
 * re-checks duplicates against the freshly cloned data repo before writing
 * so a concurrent change between Validate and Execute doesn't slip through.
 */
@Injectable()
export class ItemImportExecutorService {
    private readonly logger = new Logger(ItemImportExecutorService.name);

    constructor(
        private readonly gitFacade: GitFacadeService,
        private readonly itemImportService: ItemImportService,
        // Quality gates (audit W3 M3) — @Optional() and APPENDED LAST so
        // existing positional constructions keep working; absent behaves as
        // `checksPolicy: 'off'`, i.e. the pre-gate behaviour.
        @Optional() private readonly prGate?: PullRequestGateService,
    ) {}

    async executeImport(
        work: Work,
        user: User,
        input: ExecuteImportInput,
    ): Promise<ExecuteImportResult> {
        const workOwner = work.user as User;
        const committer = work.resolveCommitter(user);
        const repo = work.getDataRepo();
        const owner = work.getRepoOwner();
        const provider = work.gitProvider;

        const dest = await this.gitFacade.cloneOrPull(
            { owner, repo, committer },
            { userId: workOwner.id, providerId: work.gitProvider, workId: work.id },
        );

        const data = await DataRepository.create(dest);
        const config = await data.getConfig().catch((error) => {
            this.logger.warn('Failed to read directory config; assuming autoapproval=false', error);
            return null;
        });
        const autoApproval = config?.autoapproval === true;

        // Snapshot existing items for duplicate detection at execute time.
        const existingItems = await this.readExistingItems(data);

        const defaultBranch = await this.gitFacade.getMainBranch(provider, dest);
        const shouldCreatePR = !autoApproval;
        let branchName: string | null = null;
        if (shouldCreatePR) {
            branchName = await this.gitFacade.switchBranch(
                provider,
                dest,
                `items-import-${Date.now()}`,
                true,
            );
        } else if (defaultBranch) {
            await this.gitFacade.switchBranch(provider, dest, defaultBranch);
        }

        const written = await this.writeRows(data, input, existingItems);
        const { createdCount, updatedCount, skippedCount, errors } = written;

        const wrote = createdCount + updatedCount;
        if (wrote === 0) {
            this.logger.log(
                `Bulk import: no items written (skipped=${skippedCount}, errors=${errors.length}) — skipping commit/push`,
            );
            return resultOf(input, written);
        }

        await this.gitFacade.add(provider, dest, '.');
        const commitTitle = buildCommitTitle(createdCount, updatedCount);
        await this.gitFacade.commit(provider, dest, commitTitle, committer);
        await this.gitFacade.push(
            { dir: dest },
            { userId: workOwner.id, providerId: work.gitProvider, workId: work.id },
        );

        if (!shouldCreatePR || !branchName || !defaultBranch) {
            return { ...resultOf(input, written), direct_commit: true };
        }

        // Quality gates (audit W3 M3) — the rows are committed and pushed on
        // the import branch; the PR is what the gate can withhold.
        if (this.prGate) {
            const decision = await this.prGate.evaluate({
                work,
                cwd: dest,
                context: `item-import work=${work.id}`,
            });
            if (!decision.allowed) {
                return {
                    ...resultOf(input, written),
                    pr_withheld_reason:
                        `No pull request was opened: the Work's quality gate is ` +
                        `'${decision.gateStatus}'. ${decision.reason ?? ''} The imported rows are ` +
                        `committed on branch \`${branchName}\`.`,
                };
            }
        }

        const prTitle = `${commitTitle} - ${format(new Date(), 'MM/dd/yyyy HH:mm')}`;
        const prBody =
            `Bulk CSV/Excel item import.\n\n` +
            `- Created: ${createdCount}\n` +
            `- Updated: ${updatedCount}\n` +
            `- Skipped (duplicates): ${skippedCount}\n` +
            `- Errors: ${errors.length}\n\n` +
            `Generated by [${appConfig.branding.getAppName()}](${appConfig.branding.getPlatformWebsite()})`;

        const pr = await this.gitFacade.createPullRequest(
            {
                owner,
                repo,
                head: branchName,
                base: defaultBranch,
                title: prTitle,
                body: prBody,
            },
            {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
        );
        this.logger.log(`Bulk-import PR #${pr.number} created for work ${work.slug}`);

        return {
            ...resultOf(input, written),
            pr_url: pr.url,
            pr_number: pr.number,
        };
    }

    private async readExistingItems(data: DataRepository): Promise<ItemData[]> {
        return (await data.getItems()).filter(
            (entry): entry is NonNullable<typeof entry> => entry !== null,
        );
    }

    /**
     * Write the valid rows of an import into the checkout. Pass 1 is serial and CPU-only: it
     * revalidates each row, decides which item it is and claims the slug, so two rows of the file
     * never get one place without either of them knowing. Pass 2 (the `pMap`) only writes what the
     * plan says.
     */
    private async writeRows(
        data: DataRepository,
        input: ExecuteImportInput,
        existingItems: readonly ItemData[],
    ): Promise<ImportWrite> {
        // An import file has no relations column, so an item it updates keeps
        // the relations its YAML has.
        const relationsBySlug = new Map<string, ItemRelation[]>();
        for (const item of existingItems) {
            if (item.slug && Array.isArray(item.relations)) {
                relationsBySlug.set(item.slug, [...item.relations]);
            }
        }

        const validRows = input.rows.filter(
            (row): row is ImportRowValidation & { data: ImportRowData } =>
                row.valid && row.data !== undefined,
        );

        let createdCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        const errors: { rowIndex: number; message: string }[] = [];

        type PlanEntry =
            | { kind: 'create'; rowIndex: number; itemData: MutableItemData }
            | { kind: 'update'; rowIndex: number; itemData: MutableItemData };
        const plan: PlanEntry[] = [];
        const identities = new ImportIdentities(
            existingItems,
            validRows.map((row) => row.data),
            input.duplicate_strategy,
        );

        for (const row of validRows) {
            const revalidated = this.itemImportService.revalidateImportRowData(
                row.data,
                row.rowIndex,
            );
            if (!revalidated.valid || !revalidated.data) {
                errors.push({
                    rowIndex: row.rowIndex,
                    message: `Server-side validation failed: ${revalidated.errors.join('; ')}`,
                });
                continue;
            }
            const { slug, duplicate, isRepeat } = identities.identify(revalidated.data);
            if (duplicate && input.duplicate_strategy === 'skip') {
                skippedCount += 1;
                continue;
            }
            if (isRepeat) {
                errors.push({
                    rowIndex: row.rowIndex,
                    message: `Not written: an earlier row of the file is the same item ("${slug}")`,
                });
                continue;
            }

            const itemData = this.buildItemData(revalidated.data, slug);
            if (!duplicate) {
                plan.push({ kind: 'create', rowIndex: row.rowIndex, itemData });
                continue;
            }

            const existingRelations = relationsBySlug.get(slug);
            if (existingRelations) {
                itemData.relations = existingRelations;
            }
            plan.push({ kind: 'update', rowIndex: row.rowIndex, itemData });
        }

        const writeEntry = async (entry: PlanEntry): Promise<void> => {
            try {
                if (entry.kind === 'update') {
                    await data.writeItem(entry.itemData);
                    updatedCount += 1;
                    return;
                }
                await data.createItemDir(entry.itemData);
                await data.writeItem(entry.itemData);
                createdCount += 1;
            } catch (error) {
                this.logger.error(
                    `Failed to write item at row ${entry.rowIndex}`,
                    error instanceof Error ? error.stack : String(error),
                );
                errors.push({
                    rowIndex: entry.rowIndex,
                    message: error instanceof Error ? error.message : String(error),
                });
            }
        };
        await pMap(plan, writeEntry, { concurrency: WRITE_CONCURRENCY });

        return { createdCount, updatedCount, skippedCount, errors };
    }

    private buildItemData(row: ImportRowData, slug: string): MutableItemData {
        // Prefer `categories` (array) when provided; fall back to `category`
        // string. Matches `ItemSubmissionService.submitItem`'s handling.
        const category: MutableItemData['category'] | undefined =
            row.categories && row.categories.length > 0
                ? row.categories
                : row.category && row.category.length > 0
                  ? row.category
                  : undefined;
        return {
            name: row.name,
            description: row.description,
            source_url: row.source_url,
            category: category ?? '',
            tags: row.tags ?? [],
            featured: row.featured ?? false,
            order: row.order,
            slug,
            brand: row.brand,
            brand_logo_url: row.brand_logo_url ?? null,
            images: row.images ?? [],
        };
    }
}

function resultOf(input: ExecuteImportInput, written: ImportWrite): ImportResult {
    return {
        total: input.rows.length,
        created: written.createdCount,
        updated: written.updatedCount,
        skipped: written.skippedCount,
        errors: written.errors,
    };
}

function buildCommitTitle(created: number, updated: number): string {
    if (created > 0 && updated > 0) {
        return `Bulk import: ${created} created, ${updated} updated`;
    }
    if (created > 0) {
        return `Bulk import: ${created} item${created === 1 ? '' : 's'} added`;
    }
    return `Bulk import: ${updated} item${updated === 1 ? '' : 's'} updated`;
}
