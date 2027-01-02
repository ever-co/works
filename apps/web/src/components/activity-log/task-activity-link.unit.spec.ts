import { describe, expect, it } from 'vitest';
import type { WorkspaceScope } from '@/lib/workspace-scope';
import { taskActivityHref } from './task-activity-link';

const TASK_ID = 'f895f243-8c1d-4b7e-9a51-2d0c6e4b7a10';
const ORGANIZATION = { id: 'org-1', slug: 'northwind-garden-guides' };
const PERSONAL_PAGE: WorkspaceScope = { kind: 'personal' };
const ORGANIZATION_PAGE: WorkspaceScope = { kind: 'organization', slug: ORGANIZATION.slug };

describe('taskActivityHref', () => {
    it("opens a Task of an Organization at that Organization's address from a personal page", () => {
        expect(
            taskActivityHref({
                taskId: TASK_ID,
                organizationId: ORGANIZATION.id,
                organizations: [ORGANIZATION],
                pageScope: PERSONAL_PAGE,
            }),
        ).toBe(`/org/northwind-garden-guides/tasks/${TASK_ID}`);
    });

    it("opens a Task of an Organization at that Organization's address from another Organization's page", () => {
        const otherOrganization = { id: 'org-2', slug: 'riverside-allotments' };

        expect(
            taskActivityHref({
                taskId: TASK_ID,
                organizationId: ORGANIZATION.id,
                organizations: [otherOrganization, ORGANIZATION],
                pageScope: { kind: 'organization', slug: otherOrganization.slug },
            }),
        ).toBe(`/org/northwind-garden-guides/tasks/${TASK_ID}`);
    });

    it('opens a personal Task from a personal page', () => {
        expect(
            taskActivityHref({
                taskId: TASK_ID,
                organizationId: null,
                organizations: [ORGANIZATION],
                pageScope: PERSONAL_PAGE,
            }),
        ).toBe(`/tasks/${TASK_ID}`);
    });

    it("gives no address to a personal Task on an Organization's page", () => {
        expect(
            taskActivityHref({
                taskId: TASK_ID,
                organizationId: null,
                organizations: [ORGANIZATION],
                pageScope: ORGANIZATION_PAGE,
            }),
        ).toBeNull();
    });

    it('gives no address to a row that does not say its Organization', () => {
        expect(
            taskActivityHref({
                taskId: TASK_ID,
                organizations: [ORGANIZATION],
                pageScope: PERSONAL_PAGE,
            }),
        ).toBeNull();
    });

    it('gives no address to a Task of an Organization the reader is not in', () => {
        expect(
            taskActivityHref({
                taskId: TASK_ID,
                organizationId: 'org-elsewhere',
                organizations: [ORGANIZATION],
                pageScope: PERSONAL_PAGE,
            }),
        ).toBeNull();
    });

    it('gives no address to a personal Task on a page whose workspace is unknown', () => {
        expect(
            taskActivityHref({
                taskId: TASK_ID,
                organizationId: null,
                organizations: [],
                pageScope: null,
            }),
        ).toBeNull();
    });
});
