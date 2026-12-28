import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { WorkDeploymentRepository } from '@src/database/repositories/work-deployment.repository';
import { WorkRepository } from '@src/database/repositories/work.repository';
import {
    DeploymentEnvironment,
    DeploymentTriggerSource,
    type WorkDeployment,
} from '@src/entities/work-deployment.entity';
import type { Work } from '@src/entities/work.entity';
import { DeploymentCompletedEvent } from '@src/events/deployment.events';
import { NotificationService } from '@src/notifications/notification.service';

/** A check that gave up says nothing about the site: it may have come up later. */
const MAYBE_LIVE_STATES: readonly string[] = ['READY', 'TIMEOUT'];

/**
 * Tells that the site of a Work is live (`work_published`), once per
 * deployment: the owner, and the person who started the deployment.
 *
 * A preview is not the site. An automatic redeploy of a site that was live
 * before changes nothing a person waits for, so it stays quiet too.
 *
 * Best-effort: the deployment is recorded already.
 */
@Injectable()
export class WorkPublishedNoticeService {
    private readonly logger = new Logger(WorkPublishedNoticeService.name);

    constructor(
        private readonly deployments: WorkDeploymentRepository,
        private readonly works: WorkRepository,
        @Optional() private readonly notifications?: NotificationService,
    ) {}

    @OnEvent(DeploymentCompletedEvent.EVENT_NAME, { async: true })
    async onDeploymentCompleted(event: DeploymentCompletedEvent): Promise<void> {
        const { work, deploymentId, url } = event.payload;
        if (!this.notifications || !deploymentId) {
            return;
        }
        try {
            const deployment = await this.deployments.findById(deploymentId);
            if (deployment?.environment !== DeploymentEnvironment.PRODUCTION) {
                return;
            }
            const isManual = deployment.triggerSource === DeploymentTriggerSource.MANUAL;
            if (isManual || !(await this.wasMaybeLiveBefore(deployment))) {
                await this.tell(work, deployment, url);
            }
        } catch (error) {
            this.logger.warn(`Failed to tell that work ${work.id} is published: ${error}`);
        }
    }

    /**
     * The address of the site started to answer after the check of its
     * deployment was over. An earlier version of the site answers the same way,
     * so this speaks only for a site that was not live before.
     */
    async onSiteAnswers(workId: string, url: string): Promise<void> {
        if (!this.notifications) {
            return;
        }
        try {
            const deployment = await this.deployments.findLatest(
                workId,
                DeploymentEnvironment.PRODUCTION,
            );
            if (!deployment || (await this.wasMaybeLiveBefore(deployment))) {
                return;
            }
            const work = await this.works.findById(workId);
            if (work) {
                await this.tell(work, deployment, url);
            }
        } catch (error) {
            this.logger.warn(`Failed to tell that work ${workId} is published: ${error}`);
        }
    }

    private async wasMaybeLiveBefore(deployment: WorkDeployment): Promise<boolean> {
        const all = await this.deployments.findByWork(deployment.workId, {
            environment: DeploymentEnvironment.PRODUCTION,
        });
        return all.some(
            (other) => other.id !== deployment.id && MAYBE_LIVE_STATES.includes(other.state),
        );
    }

    private async tell(work: Work, deployment: WorkDeployment, url?: string): Promise<void> {
        const userIds = new Set([work.userId]);
        if (deployment.triggeredByUserId) {
            userIds.add(deployment.triggeredByUserId);
        }
        for (const userId of userIds) {
            await this.notifications?.notifyWorkPublished({
                userId,
                workId: work.id,
                workName: work.name,
                deploymentId: deployment.id,
                url: url ?? deployment.website,
            });
        }
    }
}
