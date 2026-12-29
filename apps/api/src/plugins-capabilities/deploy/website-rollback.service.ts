import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DistributedTaskLockService } from '@ever-works/agent/cache';
import { WorkDeploymentRepository } from '@ever-works/agent/database';
import {
    DeploymentEnvironment,
    DeploymentTriggerSource,
    type WorkDeployment,
} from '@ever-works/agent/entities';
import { DeployService, type DeployResult } from './deploy.service';

/** The deployment does not say which version of the website it put online. */
export const DEPLOYMENT_VERSION_UNKNOWN_CODE = 'deployment_version_unknown';
export const DEPLOYMENT_IN_PROGRESS_CODE = 'deployment_in_progress';

/** A deployment without an ending after this long has stopped without telling anyone. */
const LONGEST_SITE_BUILD_MS = 60 * 60 * 1000;
/** A start pushes the settings of the build and asks GitHub, which takes minutes at most. */
const LONGEST_START_MS = 15 * 60 * 1000;

export interface WebsiteRollback {
    workId: string;
    target: WorkDeployment;
    /** Whose credentials the website deploys with: its owner's, whoever on the team asks. */
    deployUserId: string;
    requestedByUserId: string;
}

/** Puts a website back to the version of an earlier deployment, one start at a time. */
@Injectable()
export class WebsiteRollbackService {
    constructor(
        private readonly deployService: DeployService,
        private readonly deploymentRepository: WorkDeploymentRepository,
        private readonly locks: DistributedTaskLockService,
    ) {}

    async start(rollback: WebsiteRollback): Promise<DeployResult> {
        const { target, workId } = rollback;
        if (!target.commitSha) {
            throw new BadRequestException({
                status: 'error',
                code: DEPLOYMENT_VERSION_UNKNOWN_CODE,
                message:
                    "This deployment doesn't say which version it was, so the website cannot go " +
                    'back to it. Nothing was changed.',
            });
        }

        const { acquired, result } = await this.locks.runExclusive(
            `website-rollback:${workId}`,
            () => this.startUnlessDeploying(rollback),
            { ttlMs: LONGEST_START_MS, maxLifetimeMs: LONGEST_START_MS },
        );
        if (!acquired || !result) {
            throw deploymentInProgress();
        }
        return result;
    }

    private async startUnlessDeploying(rollback: WebsiteRollback): Promise<DeployResult> {
        const { workId, target, deployUserId, requestedByUserId } = rollback;
        const latest = await this.deploymentRepository.findLatest(
            workId,
            DeploymentEnvironment.PRODUCTION,
        );
        if (latest && isRunning(latest)) {
            throw deploymentInProgress();
        }
        return this.deployService.deploy(workId, deployUserId, {
            environment: DeploymentEnvironment.PRODUCTION,
            branch: target.branch,
            commitSha: target.commitSha,
            triggerSource: DeploymentTriggerSource.MANUAL,
            requestedByUserId,
        });
    }
}

function isRunning(deployment: WorkDeployment): boolean {
    if (deployment.isTerminal()) {
        return false;
    }
    const age = Date.now() - new Date(deployment.createdAt).getTime();
    return age < LONGEST_SITE_BUILD_MS;
}

function deploymentInProgress(): ConflictException {
    return new ConflictException({
        status: 'error',
        code: DEPLOYMENT_IN_PROGRESS_CODE,
        message:
            'A deployment of this website is still running. Wait until it has ended, then try again.',
    });
}
