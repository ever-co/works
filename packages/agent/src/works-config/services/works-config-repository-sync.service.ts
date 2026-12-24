import { Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { GitCommitter } from '@ever-works/plugin';
import { WorkRepository } from '@src/database/repositories/work.repository';
import { isAppWork } from '@src/works/app-work-guard';
import { isNonFastForwardPushError } from '@src/utils/git-push.utils';
import { GitFacadeService, type GitFacadeOptions } from '@src/facades/git.facade';
import { DataRepository } from '@src/generators/data-generator/data-repository';
import type { User } from '@src/entities/user.entity';
import { WorksConfigSyncFailedEvent, type WorksConfigSyncReason } from '@src/events';
import { WorksConfigProjectionService } from './works-config-projection.service';
import { WorksConfigWriterService } from './works-config-writer.service';

/** Pushes in all, when each one before was refused because somebody pushed after the pull. */
const PUSH_ATTEMPTS = 3;

export type WorksConfigRepositorySyncOptions = {
    workId: string;
    userId: string;
    reason: WorksConfigSyncReason;
};

@Injectable()
export class WorksConfigRepositorySyncService {
    private readonly logger = new Logger(WorksConfigRepositorySyncService.name);

    constructor(
        private readonly workRepository: WorkRepository,
        private readonly gitFacade: GitFacadeService,
        private readonly projection: WorksConfigProjectionService,
        private readonly writer: WorksConfigWriterService,
        @Optional()
        private readonly eventEmitter?: EventEmitter2,
    ) {}

    /**
     * Every git-facade call here passes `workId`, and that is load-bearing.
     *
     * `GitFacade.resolveToken` short-circuits to the platform PAT via
     * `tryResolveEverWorksGitPlatformToken`, whose FIRST line is
     * `if (!options.workId) return null`. It needs the id to look the Work up
     * and check `storageProvider === ever-works-git`.
     *
     * These calls used to pass only `{ userId, providerId }`. So for a Work on
     * managed storage the short-circuit could never fire, the facade fell
     * through to the per-user credential lookup, and sync died with
     *
     *     NoGitCredentialsError: No connected account found for user <id>
     *     with provider github
     *
     * which the API surfaced as `400 Repository not found`. A user on managed
     * storage has no personal GitHub connection BY DESIGN — that is the whole
     * point of the option — so Work creation failed for every such user while
     * the repo lived in the platform org they were never asked to connect to.
     */
    async syncWork(options: WorksConfigRepositorySyncOptions): Promise<void> {
        const work = await this.workRepository.findById(options.workId);
        if (!work?.user) {
            this.logger.warn(
                `Skipping .works/works.yml sync for ${options.workId}: work or owner was not found`,
            );
            return;
        }
        // APW-01 T10 (lane aw-safety) — an App Work's `.works/works.yml` is the member's App spec,
        // in the member's own repository; this writer must never commit a generated one over it.
        if (isAppWork(work)) {
            this.logger.debug(`Skipping .works/works.yml sync for App Work ${options.workId}`);
            return;
        }

        const owner = work.getRepoOwner('data');
        const repo = work.getDataRepo();
        const committer = work.resolveCommitter(work.user as User);

        try {
            if (!work.generationFinishedAt) {
                const repositoryExists = await this.gitFacade.repositoryExists(owner, repo, {
                    userId: options.userId,
                    providerId: work.gitProvider,
                    workId: work.id,
                });
                if (!repositoryExists) {
                    // The first generation creates the data repository and writes
                    // `.works/works.yml` from the Work's settings at that moment.
                    // A Work that generated before keeps the failure event: its
                    // repository was deleted or the token lost access to it.
                    this.logger.debug(
                        `Skipping .works/works.yml sync for ${owner}/${repo}: the data repository is not created yet`,
                    );
                    return;
                }
            }

            const dest = await this.gitFacade.cloneOrPull(
                { owner, repo, committer },
                { userId: options.userId, providerId: work.gitProvider, workId: work.id },
            );
            const dataRepository = await DataRepository.create(dest);

            await this.writer.writeToDataRepository({
                work,
                dataRepository,
                request: await this.projection.buildWriteRequest(work),
            });

            const changes = await this.gitFacade.getStatus(work.gitProvider, dataRepository.dir);
            if (changes.length > 0) {
                await this.gitFacade.addAll(work.gitProvider, dataRepository.dir);
                await this.gitFacade.commit(
                    work.gitProvider,
                    dataRepository.dir,
                    `sync .works/works.yml after ${options.reason}`,
                    committer,
                );
            } else {
                const hasUnsentCommit = await this.hasUnsentCommit(
                    work.gitProvider,
                    dataRepository.dir,
                );
                if (!hasUnsentCommit) {
                    this.logger.debug(`.works/works.yml already up to date for ${owner}/${repo}`);
                    return;
                }
            }
            await this.gitFacade.pull(dest, committer, {
                userId: options.userId,
                providerId: work.gitProvider,
                workId: work.id,
            });
            await this.pushSyncedConfig(dest, committer, {
                userId: options.userId,
                providerId: work.gitProvider,
                workId: work.id,
            });
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);

            this.logger.warn(
                `Failed to sync .works/works.yml for ${owner}/${repo}: ${errorMessage}`,
            );
            this.eventEmitter?.emit(
                WorksConfigSyncFailedEvent.EVENT_NAME,
                new WorksConfigSyncFailedEvent(
                    work.id,
                    options.userId,
                    options.reason,
                    `${owner}/${repo}`,
                    errorMessage,
                ),
            );
        }
    }

    /**
     * Whether the checkout's branch holds a commit its remote does not. A sync whose push was
     * refused leaves its commit in the checkout, so the next sync finds the file already written
     * and must still send that commit.
     */
    private async hasUnsentCommit(providerId: string, dir: string): Promise<boolean> {
        const branch = await this.gitFacade.getCurrentBranch(providerId, dir);
        if (!branch) {
            return false;
        }
        const local = await this.gitFacade.resolveRef(providerId, dir, `refs/heads/${branch}`);
        const remote = await this.gitFacade.resolveRef(
            providerId,
            dir,
            `refs/remotes/origin/${branch}`,
        );
        const hasLocalCommit = local !== null;
        return hasLocalCommit && local !== remote;
    }

    /**
     * A push refused because somebody pushed after the pull gets their commits pulled in and is
     * sent again. The remote's history is never rewritten: when the push is still refused, the
     * error reaches the failure event and the next sync tries again.
     */
    private async pushSyncedConfig(
        dir: string,
        committer: GitCommitter,
        gitOptions: GitFacadeOptions,
    ): Promise<void> {
        for (let attempt = 1; ; attempt += 1) {
            try {
                await this.gitFacade.push({ dir }, gitOptions);
                return;
            } catch (error) {
                const canTryAgain = attempt < PUSH_ATTEMPTS && isNonFastForwardPushError(error);
                if (!canTryAgain) {
                    throw error;
                }
                await this.gitFacade.pull(dir, committer, gitOptions);
            }
        }
    }
}
