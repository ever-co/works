import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ActivityLogService } from '@ever-works/agent/activity-log';
import { WorkGenerationHistoryRepository } from '@ever-works/agent/database';
import {
    ActivityActionType,
    ActivityStatus,
    type CreateActivityLogDto,
} from '@ever-works/agent/entities';
import {
    UserCreatedEvent,
    UserConfirmedEvent,
    UserPasswordChangedEvent,
    MemberInvitedEvent,
} from '../events';
import {
    WorkCreatedEvent,
    WorkGenerationCompletedEvent,
    WorksConfigSyncFailedEvent,
    DeploymentDispatchedEvent,
    DeploymentCompletedEvent,
    DeploymentFailedEvent,
} from '@ever-works/agent/events';

const DEPLOYMENT_DISPATCHED_ACTION = 'deployment.dispatched';

@Injectable()
export class ActivityLogListener {
    private readonly logger = new Logger(ActivityLogListener.name);

    constructor(
        private readonly activityLogService: ActivityLogService,
        private readonly generationHistoryRepository: WorkGenerationHistoryRepository,
    ) {}

    @OnEvent(WorkCreatedEvent.EVENT_NAME)
    async onWorkCreated(event: WorkCreatedEvent) {
        try {
            // When the platform provisions the underlying repo on the user's
            // behalf (EW-614 — "Ever Works Git" storage), the event carries a
            // `platformActor` payload. We record it under `metadata.actor` so
            // the activity-log UI can show "Ever Works (on your behalf)"
            // instead of attributing the action to the user alone.
            const metadata = event.platformActor
                ? {
                      actor: {
                          kind: event.platformActor.actorKind,
                          id: event.platformActor.actor,
                      },
                      repository: {
                          fullName: event.platformActor.repoFullName,
                          htmlUrl: event.platformActor.htmlUrl,
                      },
                  }
                : undefined;

            await this.activityLogService.log({
                userId: event.work.userId,
                workId: event.work.id,
                actionType: ActivityActionType.WORK_CREATED,
                action: 'work.created',
                status: ActivityStatus.COMPLETED,
                summary: `Created work: ${event.work.name}`,
                metadata,
            });
        } catch (error) {
            this.logger.error('Failed to log work created activity:', error);
        }
    }

    @OnEvent(WorkGenerationCompletedEvent.EVENT_NAME)
    async onGenerationCompleted(event: WorkGenerationCompletedEvent) {
        try {
            const work = event.work;
            const latestHistory = await this.generationHistoryRepository.findLatestCompletedByWork(
                work.id,
            );
            const status = this.activityLogService.resolveGenerationActivityStatus(work);
            const summary = this.activityLogService.formatGenerationCompletionSummary(
                work,
                latestHistory,
            );

            const details = {
                itemsCount: latestHistory?.totalItemsCount ?? work.itemsCount ?? 0,
                newItemsCount: latestHistory?.newItemsCount ?? 0,
                updatedItemsCount: latestHistory?.updatedItemsCount ?? 0,
                generateStatus: work.generateStatus,
            };

            const inProgressEntry = await this.activityLogService.findLatestByUserWorkActionStatus({
                userId: work.userId,
                workId: work.id,
                actionType: ActivityActionType.GENERATION,
                status: ActivityStatus.IN_PROGRESS,
            });

            if (inProgressEntry) {
                await this.activityLogService.updateStatus(inProgressEntry.id, status, details, {
                    action: 'generation.completed',
                    summary,
                });
                return;
            }

            await this.activityLogService.log({
                userId: work.userId,
                workId: work.id,
                actionType: ActivityActionType.GENERATION,
                action: 'generation.completed',
                status,
                summary,
                details,
            });
        } catch (error) {
            this.logger.error('Failed to log generation completed activity:', error);
        }
    }

    @OnEvent(WorksConfigSyncFailedEvent.EVENT_NAME)
    async onWorksConfigSyncFailed(event: WorksConfigSyncFailedEvent) {
        try {
            await this.activityLogService.log({
                userId: event.userId,
                workId: event.workId,
                actionType: ActivityActionType.WORKS_CONFIG_SYNC,
                action: 'works_config.sync_failed',
                status: ActivityStatus.FAILED,
                summary: `Failed to sync .works/works.yml to ${event.repository}`,
                details: {
                    reason: event.reason,
                    repository: event.repository,
                    error: event.errorMessage,
                },
            });
        } catch (error) {
            this.logger.error('Failed to log .works/works.yml sync failure activity:', error);
        }
    }

    @OnEvent(UserCreatedEvent.EVENT_NAME)
    async onUserCreated(event: UserCreatedEvent) {
        try {
            await this.activityLogService.log({
                userId: event.user.id,
                actionType: ActivityActionType.USER_SIGNUP,
                action: 'user.signup',
                status: ActivityStatus.COMPLETED,
                summary: 'Account created',
            });
        } catch (error) {
            this.logger.error('Failed to log user signup activity:', error);
        }
    }

    @OnEvent(UserConfirmedEvent.EVENT_NAME)
    async onUserConfirmed(event: UserConfirmedEvent) {
        try {
            await this.activityLogService.log({
                userId: event.user.id,
                actionType: ActivityActionType.USER_LOGIN,
                action: 'user.confirmed',
                status: ActivityStatus.COMPLETED,
                summary: `Signed in via ${event.user.registrationProvider || 'email'}`,
            });
        } catch (error) {
            this.logger.error('Failed to log user confirmed activity:', error);
        }
    }

    @OnEvent(UserPasswordChangedEvent.EVENT_NAME)
    async onPasswordChanged(event: UserPasswordChangedEvent) {
        try {
            await this.activityLogService.log({
                userId: event.user.id,
                actionType: ActivityActionType.PASSWORD_CHANGED,
                action: 'user.password_changed',
                status: ActivityStatus.COMPLETED,
                summary: 'Password changed',
                ipAddress: event.ipAddress,
            });
        } catch (error) {
            this.logger.error('Failed to log password changed activity:', error);
        }
    }

    @OnEvent(MemberInvitedEvent.EVENT_NAME)
    async onMemberInvited(event: MemberInvitedEvent) {
        try {
            await this.activityLogService.log({
                userId: event.inviter.id,
                workId: event.work.id,
                actionType: ActivityActionType.MEMBER_INVITED,
                action: 'member.invited',
                status: ActivityStatus.COMPLETED,
                summary: `Invited ${event.invitee.email} as ${event.role} to ${event.work.name}`,
                details: {
                    inviteeEmail: event.invitee.email,
                    role: event.role,
                },
            });
        } catch (error) {
            this.logger.error('Failed to log member invited activity:', error);
        }
    }

    @OnEvent(DeploymentDispatchedEvent.EVENT_NAME)
    async onDeploymentDispatched(event: DeploymentDispatchedEvent) {
        try {
            const { work, userId, providerId, providerName } = event.payload;
            await this.activityLogService.log({
                userId,
                workId: work.id,
                actionType: ActivityActionType.DEPLOYMENT,
                action: DEPLOYMENT_DISPATCHED_ACTION,
                status: ActivityStatus.IN_PROGRESS,
                summary: `Dispatched deployment workflow for ${work.name} via ${providerName}`,
                details: { providerId, providerName },
            });
        } catch (error) {
            this.logger.error('Failed to log deployment dispatched activity:', error);
        }
    }

    @OnEvent(DeploymentCompletedEvent.EVENT_NAME)
    async onDeploymentCompleted(event: DeploymentCompletedEvent) {
        try {
            const { work, userId, providerId, providerName, url } = event.payload;
            await this.recordDeploymentOutcome({
                userId,
                workId: work.id,
                actionType: ActivityActionType.DEPLOYMENT,
                action: 'deployment.succeeded',
                status: ActivityStatus.COMPLETED,
                summary: url
                    ? `Deployed ${work.name} to ${url}`
                    : `Deployed ${work.name} via ${providerName}`,
                details: { providerId, providerName, url },
            });
        } catch (error) {
            this.logger.error('Failed to log deployment completed activity:', error);
        }
    }

    @OnEvent(DeploymentFailedEvent.EVENT_NAME)
    async onDeploymentFailed(event: DeploymentFailedEvent) {
        try {
            const { work, userId, providerId, providerName, terminalState, error } = event.payload;
            const action =
                terminalState === 'CANCELED' ? 'deployment.cancelled' : 'deployment.failed';
            const status =
                terminalState === 'CANCELED' ? ActivityStatus.CANCELLED : ActivityStatus.FAILED;
            await this.recordDeploymentOutcome({
                userId,
                workId: work.id,
                actionType: ActivityActionType.DEPLOYMENT,
                action,
                status,
                summary: `Deployment ${terminalState.toLowerCase()} for ${work.name} via ${providerName}`,
                details: { providerId, providerName, terminalState, error },
            });
        } catch (err) {
            this.logger.error('Failed to log deployment failed activity:', err);
        }
    }

    /**
     * A deploy is one row: its terminal event moves the row written at dispatch to the
     * final status. When no dispatched row is in progress (its write failed), the
     * outcome is written as a new row so it is not lost.
     */
    private async recordDeploymentOutcome(
        entry: CreateActivityLogDto & { workId: string },
    ): Promise<void> {
        const dispatchedEntry = await this.findDispatchedDeploymentEntry(
            entry.userId,
            entry.workId,
        );
        if (!dispatchedEntry) {
            await this.activityLogService.log(entry);
            return;
        }
        await this.activityLogService.updateStatus(
            dispatchedEntry.id,
            entry.status,
            entry.details,
            {
                action: entry.action,
                summary: entry.summary,
            },
        );
    }

    /**
     * A rollback writes its own in-progress deployment row right after dispatching,
     * so the newest in-progress deployment row is not always the dispatched one.
     */
    private async findDispatchedDeploymentEntry(userId: string, workId: string) {
        const { activities } = await this.activityLogService.findAll({
            userId,
            workId,
            actionType: ActivityActionType.DEPLOYMENT,
            status: ActivityStatus.IN_PROGRESS,
        });
        return activities.find((activity) => activity.action === DEPLOYMENT_DISPATCHED_ACTION);
    }
}
