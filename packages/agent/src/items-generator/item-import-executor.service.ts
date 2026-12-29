import { Injectable, Logger, Optional } from '@nestjs/common';
import pMap from 'p-map';
import { format } from 'date-fns';
import type { ItemData, MutableItemData } from '@ever-works/contracts';
import { GitFacadeService, type GitFacadeOptions } from '../facades/git.facade';
import { Work } from '../entities/work.entity';
import { User } from '../entities/user.entity';
import { DataRepository } from '../generators/data-generator/data-repository';
import { editedFieldsAfter } from '../generators/data-generator/edited-item-fields';
import { config as appConfig } from '../config';
import { hasOtherArticleLines, renewDefaultArticle } from './default-article';
import { ItemImportService } from './item-import.service';
import { ImportIdentities } from './item-import-identity';
import { itemAfterImport } from './item-import-update';
import { PullRequestGateService } from '../policy/pull-request-gate.service';
import { commitAndPushChange } from '../utils/git-push.utils';
import { dataCheckoutOf, inTurnOnSharedCheckout } from '../utils/shared-checkout.utils';
import type { GitCommitter } from '@ever-works/plugin';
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
    pagesNotRenewed: number;
    errors: { rowIndex: number; message: string }[];
};

/** No row of the import was written, so there is nothing to commit. */
class NothingWrittenError extends Error {
    constructor(readonly written: ImportWrite) {
        super('No item of the import was written');
    }
}

function wroteNothing(written: ImportWrite): boolean {
    return written.createdCount + written.updatedCount === 0;
}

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
        // The import switches the branch of the shared copy and writes in it: it waits for the
        // Work's other calls on that copy, and they wait for it.
        return inTurnOnSharedCheckout(dataCheckoutOf(work), () =>
            this.importInSharedCheckout(work, user, input),
        );
    }

    private async importInSharedCheckout(
        work: Work,
        user: User,
        input: ExecuteImportInput,
    ): Promise<ExecuteImportResult> {
        const workOwner = work.user as User;
        const committer = work.resolveCommitter(user);
        const clone = { owner: work.getRepoOwner(), repo: work.getDataRepo(), committer };
        const gitOptions = { userId: workOwner.id, providerId: work.gitProvider, workId: work.id };

        const dest = await this.gitFacade.cloneOrPull(clone, gitOptions);

        const data = await DataRepository.create(dest);
        const config = await data.getConfig().catch((error) => {
            this.logger.warn('Failed to read directory config; assuming autoapproval=false', error);
            return null;
        });
        const autoApproval = config?.autoapproval === true;
        if (!autoApproval) {
            return this.importAsPullRequest(work, input, dest, data, committer, gitOptions);
        }
        return this.importDirectly(work, input, dest, committer, gitOptions);
    }

    /**
     * Write the rows on the default branch and push them. A push refused because somebody pushed
     * first is taken back for the folders of the rows, and the rows are planned and written again
     * against the items the pull brought, so an item pushed meanwhile counts as there.
     */
    private async importDirectly(
        work: Work,
        input: ExecuteImportInput,
        dir: string,
        committer: GitCommitter,
        gitOptions: GitFacadeOptions,
    ): Promise<ExecuteImportResult> {
        const provider = work.gitProvider;
        const defaultBranch = await this.gitFacade.getMainBranch(provider, dir);
        if (defaultBranch) {
            await this.gitFacade.switchBranch(provider, dir, defaultBranch);
        }

        try {
            const written = await commitAndPushChange(this.gitFacade, {
                provider,
                owner: work.getRepoOwner(),
                repo: work.getDataRepo(),
                dir,
                committer,
                gitOptions,
                writeAndStage: (touched) => this.writeAndStageRows(work, dir, input, touched),
                commitMessage: (rows) => buildCommitTitle(rows.createdCount, rows.updatedCount),
            });
            return { ...resultOf(input, written), direct_commit: true };
        } catch (error) {
            if (error instanceof NothingWrittenError) {
                this.logNothingWritten(error.written);
                return resultOf(input, error.written);
            }
            throw error;
        }
    }

    private async writeAndStageRows(
        work: Work,
        dir: string,
        input: ExecuteImportInput,
        touched: string[],
    ): Promise<ImportWrite> {
        const data = await DataRepository.create(dir);
        const existingItems = await this.readExistingItems(data);
        const written = await this.writeRows(data, input, existingItems, touched, work.kind);
        if (wroteNothing(written)) {
            throw new NothingWrittenError(written);
        }
        await this.gitFacade.addAll(work.gitProvider, dir, { paths: touched });
        return written;
    }

    /** Write the rows on a new branch of the shared copy and open a pull request for them. */
    private async importAsPullRequest(
        work: Work,
        input: ExecuteImportInput,
        dest: string,
        data: DataRepository,
        committer: GitCommitter,
        gitOptions: GitFacadeOptions,
    ): Promise<ExecuteImportResult> {
        const provider = work.gitProvider;

        // The default settings that reading them wrote go out with the rows, as when the whole
        // checkout was staged.
        const touched: string[] = [];
        if (data.wroteDefaultConfig) {
            touched.push(data.getConfigFile());
        }

        // Snapshot existing items for duplicate detection at execute time.
        const existingItems = await this.readExistingItems(data);

        const defaultBranch = await this.gitFacade.getMainBranch(provider, dest);
        const branchName = await this.gitFacade.switchBranch(
            provider,
            dest,
            `items-import-${Date.now()}`,
            true,
        );

        const written = await this.writeRows(data, input, existingItems, touched, work.kind);
        const { createdCount, updatedCount, skippedCount, errors } = written;
        if (wroteNothing(written)) {
            this.logNothingWritten(written);
            return resultOf(input, written);
        }

        await this.gitFacade.addAll(provider, dest, { paths: touched });
        const commitTitle = buildCommitTitle(createdCount, updatedCount);
        await this.gitFacade.commit(provider, dest, commitTitle, committer);
        await this.gitFacade.push({ dir: dest }, gitOptions);

        if (!branchName || !defaultBranch) {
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
                owner: work.getRepoOwner(),
                repo: work.getDataRepo(),
                head: branchName,
                base: defaultBranch,
                title: prTitle,
                body: prBody,
            },
            gitOptions,
        );
        this.logger.log(`Bulk-import PR #${pr.number} created for work ${work.slug}`);

        return {
            ...resultOf(input, written),
            pr_url: pr.url,
            pr_number: pr.number,
        };
    }

    private logNothingWritten(written: ImportWrite): void {
        this.logger.log(
            `Bulk import: no items written (skipped=${written.skippedCount}, errors=${written.errors.length}) — skipping commit/push`,
        );
    }

    private async readExistingItems(data: DataRepository): Promise<ItemData[]> {
        // An updated item is written from this, and its article stays in its own file.
        return (await data.getItems({ articles: false })).filter(
            (entry): entry is NonNullable<typeof entry> => entry !== null,
        );
    }

    /**
     * Write the valid rows of an import into the checkout. Pass 1 is serial and CPU-only: it
     * revalidates each row, decides which item it is and claims the slug, so two rows of the file
     * never get one place without either of them knowing. Pass 2 (the `pMap`) only writes what the
     * plan says, and puts the folder of each item in `touched` before it writes it.
     */
    private async writeRows(
        data: DataRepository,
        input: ExecuteImportInput,
        existingItems: readonly ItemData[],
        touched: string[],
        kind: string | null | undefined,
    ): Promise<ImportWrite> {
        const existingBySlug = new Map(existingItems.map((item) => [item.slug, item] as const));

        const validRows = input.rows.filter(
            (row): row is ImportRowValidation & { data: ImportRowData } =>
                row.valid && row.data !== undefined,
        );

        let createdCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        let pagesNotRenewed = 0;
        const errors: { rowIndex: number; message: string }[] = [];

        type PlanEntry =
            | { kind: 'create'; rowIndex: number; itemData: MutableItemData }
            | {
                  kind: 'update';
                  rowIndex: number;
                  itemData: MutableItemData;
                  existing?: ItemData;
              };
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
                kind,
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

            const existing = existingBySlug.get(slug);
            if (!duplicate || !existing) {
                const itemData = this.buildItemData(revalidated.data, slug);
                plan.push({ kind: planKindOf(duplicate), rowIndex: row.rowIndex, itemData });
                continue;
            }

            const emptied = [...(revalidated.emptied ?? []), ...emptiedCellsOf(row)];
            const itemData = itemAfterImport(existing, revalidated.data, emptied);
            // An empty price cell keeps the price the product has.
            if (revalidated.data.price) {
                itemData.price = revalidated.data.price;
            }
            // Who fills in a column of the file writes it by hand.
            const editedFields = editedFieldsAfter(existing, itemData);
            if (editedFields.length > 0) {
                itemData.edited_fields = editedFields;
            }
            plan.push({ kind: 'update', rowIndex: row.rowIndex, itemData, existing });
        }

        const writeEntry = async (entry: PlanEntry): Promise<void> => {
            try {
                touched.push(data.getItemFolder(entry.itemData.slug));
                if (entry.kind === 'update') {
                    const before = await this.itemWithPageToRenew(data, entry);
                    await data.writeItem(entry.itemData);
                    updatedCount += 1;
                    const isRenewed = await this.renewPage(data, before, entry.itemData, kind);
                    if (!isRenewed) {
                        pagesNotRenewed += 1;
                    }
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

        return { createdCount, updatedCount, skippedCount, pagesNotRenewed, errors };
    }

    /**
     * An updated item as it was, with the text of its page, when a line that an item without a text
     * shows there changed. The other pages of an import of thousands of rows are not read.
     */
    private async itemWithPageToRenew(
        data: DataRepository,
        { existing, itemData }: { existing?: ItemData; itemData: MutableItemData },
    ): Promise<ItemData | null> {
        if (!existing || !hasOtherArticleLines(existing, itemData)) {
            return null;
        }
        return data.getItem(itemData.slug);
    }

    /** The item is imported whether its page can be renewed or not: the answer says which it was. */
    private async renewPage(
        data: DataRepository,
        before: ItemData | null,
        after: MutableItemData,
        kind: string | null | undefined,
    ): Promise<boolean> {
        if (!before) {
            return true;
        }
        try {
            return await renewDefaultArticle(data, before, after, after.slug, kind);
        } catch (error) {
            this.logger.warn(`Could not renew the page of item "${after.slug}"`, error);
            return false;
        }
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
        const itemData: MutableItemData = {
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
        if (row.price) {
            itemData.price = row.price;
        }
        return itemData;
    }
}

function planKindOf(duplicate: unknown): 'create' | 'update' {
    if (duplicate) {
        return 'update';
    }
    return 'create';
}

/** The rows come back from the browser, so what they say about their empty cells is checked. */
function emptiedCellsOf(row: ImportRowValidation): string[] {
    if (!Array.isArray(row.emptied)) {
        return [];
    }
    return row.emptied;
}

function resultOf(input: ExecuteImportInput, written: ImportWrite): ImportResult {
    const result: ImportResult = {
        total: input.rows.length,
        created: written.createdCount,
        updated: written.updatedCount,
        skipped: written.skippedCount,
        errors: written.errors,
    };
    if (written.pagesNotRenewed > 0) {
        result.pages_not_renewed = written.pagesNotRenewed;
    }
    return result;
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
