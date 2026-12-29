import { describe, expect, it, vi } from 'vitest';

const { isProjectWorksEnabled } = vi.hoisted(() => ({ isProjectWorksEnabled: vi.fn() }));

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('not found');
    },
    redirect: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'u1' }) }));
vi.mock('@/lib/feature-flags/project-works', () => ({ isProjectWorksEnabled }));
vi.mock('./project-form-client', () => ({ default: () => null }));

import NewProjectPage from './page';

describe('the page that creates a Project', () => {
    it('is there where the installation creates Projects', async () => {
        isProjectWorksEnabled.mockResolvedValue(true);
        await expect(NewProjectPage()).resolves.toBeTruthy();
    });

    it('is not there where it does not', async () => {
        isProjectWorksEnabled.mockResolvedValue(false);
        await expect(NewProjectPage()).rejects.toThrow('not found');
    });
});
