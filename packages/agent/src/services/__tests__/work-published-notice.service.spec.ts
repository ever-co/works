import type { WorkDeploymentRepository } from '../../database/repositories/work-deployment.repository';
import type { WorkRepository } from '../../database/repositories/work.repository';
import {
    DeploymentEnvironment,
    DeploymentTriggerSource,
    type WorkDeployment,
} from '../../entities/work-deployment.entity';
import type { Work } from '../../entities/work.entity';
import { DeploymentCompletedEvent } from '../../events/deployment.events';
import type { NotificationService } from '../../notifications/notification.service';
import { WorkPublishedNoticeService } from '../work-published-notice.service';

describe('WorkPublishedNoticeService', () => {
    const work = { id: 'work-1', name: 'Coffee guide', userId: 'owner-1' } as Work;
    const url = 'https://coffee.example.com';

    function build(deployment: Partial<WorkDeployment> = {}, earlierStates: string[] = []) {
        const row = {
            id: 'dep-1',
            workId: 'work-1',
            environment: DeploymentEnvironment.PRODUCTION,
            triggerSource: DeploymentTriggerSource.MANUAL,
            triggeredByUserId: 'owner-1',
            state: 'READY',
            ...deployment,
        };
        const earlier = earlierStates.map((state, index) => ({ id: `old-${index}`, state }));
        const deployments = {
            findById: jest.fn().mockResolvedValue(row),
            findLatest: jest.fn().mockResolvedValue(row),
            findByWork: jest.fn().mockResolvedValue([row, ...earlier]),
        };
        const notifyWorkPublished = jest.fn().mockResolvedValue(undefined);
        const service = new WorkPublishedNoticeService(
            deployments as unknown as WorkDeploymentRepository,
            { findById: jest.fn().mockResolvedValue(work) } as unknown as WorkRepository,
            { notifyWorkPublished } as unknown as NotificationService,
        );
        return { service, deployments, notifyWorkPublished };
    }

    const completed = () =>
        new DeploymentCompletedEvent({
            work,
            userId: 'owner-1',
            providerId: 'k8s',
            providerName: 'Kubernetes',
            deploymentId: 'dep-1',
            url,
        });

    it('tells the owner with the address of the site', async () => {
        const { service, notifyWorkPublished } = build({}, ['READY']);

        await service.onDeploymentCompleted(completed());

        expect(notifyWorkPublished.mock.calls).toEqual([
            [
                {
                    userId: 'owner-1',
                    workId: 'work-1',
                    workName: 'Coffee guide',
                    deploymentId: 'dep-1',
                    url,
                },
            ],
        ]);
    });

    it('tells the person who started the deployment as well', async () => {
        const { service, notifyWorkPublished } = build({ triggeredByUserId: 'member-1' });

        await service.onDeploymentCompleted(completed());

        const told = notifyWorkPublished.mock.calls.map(([args]) => args.userId);
        expect(told).toEqual(['owner-1', 'member-1']);
    });

    it('says nothing about a preview', async () => {
        const { service, notifyWorkPublished } = build({
            environment: DeploymentEnvironment.PREVIEW,
        });

        await service.onDeploymentCompleted(completed());

        expect(notifyWorkPublished).not.toHaveBeenCalled();
    });

    it.each([
        [['READY'], 0],
        [['TIMEOUT'], 0],
        [['ERROR'], 1],
        [[], 1],
    ])('after %j, tells %i times about an automatic redeploy', async (earlier, times) => {
        const { service, notifyWorkPublished } = build(
            { triggerSource: DeploymentTriggerSource.DATA_CHANGE },
            earlier,
        );

        await service.onDeploymentCompleted(completed());

        expect(notifyWorkPublished).toHaveBeenCalledTimes(times);
    });

    it.each([
        [[], 1],
        [['READY'], 0],
    ])('after %j, tells %i times that a late site answers', async (earlier, times) => {
        const { service, notifyWorkPublished } = build({ state: 'TIMEOUT' }, earlier);

        await service.onSiteAnswers('work-1', url);

        expect(notifyWorkPublished).toHaveBeenCalledTimes(times);
    });

    it('never fails the deployment', async () => {
        const { service, deployments } = build();
        deployments.findById.mockRejectedValue(new Error('no database'));
        deployments.findLatest.mockRejectedValue(new Error('no database'));
        jest.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);

        await expect(service.onDeploymentCompleted(completed())).resolves.toBeUndefined();
        await expect(service.onSiteAnswers('work-1', url)).resolves.toBeUndefined();
    });
});
