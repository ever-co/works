// Only a DI token here. The real barrel loads the whole platform, sign-in included.
jest.mock('@ever-works/agent/schedules', () => ({ SchedulesService: class {} }));

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OnboardingChecklistController } from './onboarding-checklist.controller';
import { SkipMilestoneDto } from './dto/onboarding-checklist.dto';
import type { AuthenticatedUser } from '../auth/types/auth.types';

const auth = { userId: 'user-1' } as AuthenticatedUser;
const scope = { tenantId: 'tenant-1', organizationId: 'org-1' };

function harness() {
    const checklist = {
        read: jest.fn(async () => 'read'),
        skip: jest.fn(async () => 'skip'),
        unskip: jest.fn(async () => 'unskip'),
        hide: jest.fn(async () => 'hide'),
        show: jest.fn(async () => 'show'),
        dismiss: jest.fn(async () => 'dismiss'),
    };
    const controller = new OnboardingChecklistController(
        checklist as never,
        { getScope: () => scope } as never,
    );
    return { checklist, controller };
}

describe('OnboardingChecklistController', () => {
    it('acts for the signed-in person in the active workspace only', async () => {
        const { checklist, controller } = harness();

        await controller.read(auth);
        await controller.skip(auth, { milestone: 'shipTask' });
        await controller.unskip(auth, { milestone: 'shipTask' });
        await controller.hide(auth);
        await controller.show(auth);
        await controller.dismiss(auth);

        expect(checklist.read).toHaveBeenCalledWith('user-1', scope);
        expect(checklist.skip).toHaveBeenCalledWith('user-1', scope, 'shipTask');
        expect(checklist.unskip).toHaveBeenCalledWith('user-1', scope, 'shipTask');
        expect(checklist.hide).toHaveBeenCalledWith('user-1', scope);
        expect(checklist.show).toHaveBeenCalledWith('user-1', scope);
        expect(checklist.dismiss).toHaveBeenCalledWith('user-1', scope);
    });

    it('falls back to the personal workspace without a scope', async () => {
        const { checklist } = harness();
        const controller = new OnboardingChecklistController(checklist as never);

        await controller.read(auth);

        expect(checklist.read).toHaveBeenCalledWith('user-1', {
            tenantId: null,
            organizationId: null,
        });
    });

    it.each([
        ['shipTask', 0],
        ['everything', 1],
        [undefined, 1],
    ])('validates the milestone key %p', async (milestone, errorCount) => {
        const errors = await validate(plainToInstance(SkipMilestoneDto, { milestone }));
        expect(errors).toHaveLength(errorCount);
    });
});
