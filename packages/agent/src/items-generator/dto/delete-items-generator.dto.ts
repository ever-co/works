import { IsOptional, IsString, IsBoolean, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class DeleteWorkDto {
    @IsOptional()
    @IsString()
    reason?: string;

    @IsOptional()
    @IsBoolean()
    force_delete?: boolean = false;

    @IsOptional()
    @IsBoolean()
    delete_data_repository?: boolean = false;

    @IsOptional()
    @IsBoolean()
    delete_markdown_repository?: boolean = false;

    @IsOptional()
    @IsBoolean()
    delete_website_repository?: boolean = false;

    /**
     * APW-01 T39 (FR-40a, Resolution R-15) — **Also delete stored data**.
     *
     * Honoured for `kind: 'app'` only, and only together with `confirm_slug` (FR-40b):
     * the option removes the App Work's volumes and App dependencies, so an omitted
     * flag means "keep stored data" for every caller, including chat, MCP and
     * command-line clients. `apps/mcp` lists it in the `delete_work` entry's
     * `omitArgs`, so no agent can set it through a tool argument at all.
     */
    @ApiPropertyOptional({
        description:
            'App Work only: also delete the stored data (volumes and App dependencies). ' +
            'Requires confirm_slug to equal the Work slug; omitted means stored data is kept.',
        default: false,
    })
    @IsOptional()
    @IsBoolean()
    delete_stored_data?: boolean = false;

    /**
     * APW-01 T39 (FR-40b) — the server-side half of the typed confirmation.
     *
     * `delete_stored_data: true` is refused `422 confirmation_mismatch` unless this
     * equals the App Work's **slug** exactly. Bounded because it is compared against a
     * slug, never stored: nothing legitimate needs 200 characters.
     */
    @ApiPropertyOptional({
        description:
            'App Work only: the Work slug, typed by the member. Required whenever ' +
            'delete_stored_data is true.',
        maxLength: 200,
    })
    @IsOptional()
    @IsString()
    @MaxLength(200)
    confirm_slug?: string;
}

/**
 * Why a repository the caller asked to delete is still there:
 *
 *   - `not_proven`: nothing proves that this Work created it. Its owner can delete it on GitHub.
 *   - `used_by_another_work`: another Work names it.
 *   - `platform_storage`: not proven either, and it lives in the platform's own organization,
 *     where the caller cannot delete it;
 *   - `not_confirmed`: GitHub does not answer for it or did not delete it, so it may still be
 *     there.
 *   - `recorded_under_another_name`: this Work recorded it as its website under another account
 *     or name than the one it uses now, so the delete leaves it.
 *
 * A reader that does not know a reason still names the repository.
 */
export type KeptRepositoryReason =
    | 'not_proven'
    | 'used_by_another_work'
    | 'platform_storage'
    | 'not_confirmed'
    | 'recorded_under_another_name';

export interface KeptRepositoryDto {
    /** `owner/name`. */
    repository: string;
    reason: KeptRepositoryReason;
}

export interface DeleteWorkResponseDto {
    status: 'success' | 'error' | 'pending';
    slug: string;
    message: string;
    deleted_repositories?: string[];
    /** Each repository the caller asked to delete that is or may be still there, else absent. */
    kept_repositories?: KeptRepositoryDto[];
    /**
     * APW-01 T39 (FR-40a, ACC-NEG-07) — `true` when the App runtime took over the
     * removal: the workloads are being torn down and the Work row stays (it reads
     * **Deleting…**) until `WorkLifecycleService.completeAppWorkDeletion(workId)` is
     * called. Absent for every other outcome, so every existing caller reads the same
     * shape it always did.
     */
    deleting?: boolean;
}
