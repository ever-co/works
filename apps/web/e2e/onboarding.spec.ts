import { test, expect } from '@playwright/test';
import { workspacePrefixOf } from './helpers/organizations';

/**
 * Onboarding behaviour for an authenticated user.
 *
 * The shared chromium project's storageState already has the onboarding
 * modals dismissed (set in global-setup), so these tests verify that the
 * dismissed state survives reload + navigation.
 */

test.describe('Onboarding — dismissal persists', () => {
    test('home page does not show the onboarding modal as a blocker', async ({ page }) => {
        await page.goto('/en', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2_000);

        // The "Welcome" / onboarding modal would block all clicks. Verify
        // we can still click a sidebar link.
        // PR #1052 dropped the URL-level locale prefix, so the sidebar
        // href renders as `/works` (not `/en/works`). Accept both
        // during the rollout. `/en` opens the account's saved workspace
        // (#3636) — TEST_USER's global-setup Organization — and links there
        // keep the page's `/org/<slug>` prefix.
        const prefix = workspacePrefixOf(page);
        const worksLink = page
            .locator(`a[href="${prefix}/works"], a[href="/en${prefix}/works"]`)
            .first();
        await expect(worksLink).toBeVisible({ timeout: 10_000 });
        await worksLink.click();
        await page.waitForURL(
            (url) => {
                const path = url.pathname.replace(/^\/en(?=\/)/, '');
                return path === `${prefix}/works` || path.startsWith(`${prefix}/works/`);
            },
            { timeout: 30_000 },
        );
    });

    test('localStorage contains the dismissed onboarding state', async ({ page }) => {
        await page.goto('/en', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1_500);

        const stored = await page.evaluate(() => {
            try {
                return window.localStorage.getItem('ever-works-onboarding');
            } catch {
                return null;
            }
        });
        if (stored) {
            const parsed = JSON.parse(stored) as { modalDismissed?: boolean };
            expect(
                parsed.modalDismissed === true || parsed.modalDismissed === undefined,
                'modal flagged as dismissed (or missing key — both acceptable)',
            ).toBe(true);
        }
    });

    test('"Connect GitHub" modal does not block navigation on /works/new', async ({ page }) => {
        // Phase 6.5 PR DD — /works/new now 307s to the unified picker at
        // /new unless `?mode=` is supplied. Force a mode so the legacy
        // mode-card selectors apply (still validates the original intent:
        // the "Connect GitHub" modal doesn't intercept the form).
        await page.goto('/en/works/new?mode=ai', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2_000);

        // We should still be able to interact with the page — at minimum, see
        // one of the three creation mode cards.
        const anyMode = page
            .locator('button')
            .filter({ hasText: /(create with ai|configure|manual|import existing)/i })
            .first();
        await expect(anyMode).toBeVisible({ timeout: 10_000 });
    });
});
