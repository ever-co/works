import {
    test,
    expect,
    type APIRequestContext,
    type Browser,
    type BrowserContext,
    type Page,
} from '@playwright/test';
import { API_BASE, authedHeaders, registerUserViaAPI } from './helpers/api';
import { loginViaUI } from './helpers/auth';
import {
    createOrganizationViaAPI,
    gotoDashboardWithSwitcher,
    openWorkspaceSwitcher,
    selectOrganizationInSwitcher,
    type Organization,
} from './helpers/organizations';

/**
 * The Organization switcher keeps the workspace you picked.
 *
 * Three reported failures, each reproduced here against the real stack:
 *
 *  1. "Switching sometimes doesn't switch or takes long": a pick showed no
 *     pending state and a second click raced the first. The switcher must show
 *     the target at once, with a spinner, and refuse a second pick until the
 *     Organization's page arrives.
 *  2. "Clicking around switches to another Organization": in-app links dropped
 *     the `/org/<slug>` prefix and landed in the personal scope. A link inside
 *     an Organization stays in it, and a server redirect to a bare path keeps
 *     the tab's Organization.
 *  3. "The selection is not remembered": a new tab, a bookmark of the home
 *     page or a sign-in landing opened the personal scope. The app's front
 *     door (`/`, `/dashboard`) opens the saved workspace until the user picks
 *     another, while a link to a personal page still opens that page.
 *
 * Each test signs in a fresh user in its own browser context so the saved
 * selection, the switcher menu and the cookies belong to this test alone.
 */

interface Account {
    token: string;
    context: BrowserContext;
    page: Page;
    alpha: Organization;
    beta: Organization;
}

async function signInWithTwoOrganizations(
    browser: Browser,
    request: APIRequestContext,
): Promise<Account> {
    const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const fresh = await registerUserViaAPI(request);
    const token = fresh.access_token;
    // A user with no Works gets the onboarding wizard, whose modal covers the
    // header switcher. Best-effort: older API builds answer 404.
    await request
        .post(`${API_BASE}/api/onboarding/dismiss`, { headers: authedHeaders(token) })
        .catch(() => {});
    const alpha = await createOrganizationViaAPI(request, token, `E2E Sticky Alpha ${stamp}`);
    const beta = await createOrganizationViaAPI(request, token, `E2E Sticky Beta ${stamp}`);

    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await loginViaUI(page, { email: fresh.email, password: fresh.password });
    return { token, context, page, alpha, beta };
}

async function savedSelection(request: APIRequestContext, token: string): Promise<string | null> {
    const res = await request.get(`${API_BASE}/api/users/me/scope`, {
        headers: { ...authedHeaders(token), 'x-scope-slug': '@personal' },
    });
    expect(res.status()).toBe(200);
    return ((await res.json()) as { organizationSlug: string | null }).organizationSlug;
}

function pathOf(page: Page): string {
    return new URL(page.url()).pathname;
}

test.describe('Organization switcher — the selection sticks', () => {
    test('a switch shows its target at once and is kept by new tabs, reloads and the home address', async ({
        browser,
        request,
        baseURL,
    }) => {
        test.setTimeout(180_000);
        const { token, context, page, alpha, beta } = await signInWithTwoOrganizations(
            browser,
            request,
        );
        const origin = new URL(baseURL || 'http://localhost:3000').origin;
        try {
            // A user's first Organization becomes their saved selection, so
            // the home address already opens it.
            await gotoDashboardWithSwitcher(page, baseURL, '/dashboard');
            expect(pathOf(page)).toBe(`/org/${alpha.slug}/dashboard`);
            expect(await savedSelection(request, token)).toBe(alpha.slug);

            // Symptom 1: hold the save so the pending state is observable.
            let releaseSave: () => void = () => {};
            const saveHeld = new Promise<void>((resolve) => {
                releaseSave = resolve;
            });
            await page.route('**/api/users/me/scope', async (route) => {
                if (route.request().method() === 'POST') await saveHeld;
                await route.continue();
            });

            await selectOrganizationInSwitcher(page, beta.displayName);
            const trigger = page.getByRole('button', { name: 'Switch Organization' });
            await expect(page.getByTestId('workspace-switcher-label')).toHaveText(beta.displayName);
            await expect(page.getByTestId('workspace-switcher-pending')).toBeVisible();
            await expect(trigger).toBeDisabled();
            await expect(trigger).toHaveAttribute('aria-busy', 'true');

            releaseSave();
            await page.waitForURL((url) => url.pathname === `/org/${beta.slug}/dashboard`, {
                timeout: 90_000,
            });
            await page.unroute('**/api/users/me/scope');
            await expect(page.getByTestId('workspace-switcher-label')).toHaveText(beta.displayName);
            await expect(page.getByTestId('workspace-switcher-pending')).toHaveCount(0);
            expect(await savedSelection(request, token)).toBe(beta.slug);

            // Symptom 3: a new tab at the home address opens the saved
            // Organization, keeping the query; a reload keeps it.
            const second = await context.newPage();
            await second.goto('/?view=list', { waitUntil: 'domcontentloaded' });
            expect(pathOf(second)).toBe(`/org/${beta.slug}/dashboard`);
            expect(new URL(second.url()).searchParams.get('view')).toBe('list');
            await second.goto('/dashboard', { waitUntil: 'domcontentloaded' });
            expect(pathOf(second)).toBe(`/org/${beta.slug}/dashboard`);
            await second.reload({ waitUntil: 'domcontentloaded' });
            expect(pathOf(second)).toBe(`/org/${beta.slug}/dashboard`);
            // A link to a personal page opens that page, not the Organization's.
            await second.goto('/works', { waitUntil: 'domcontentloaded' });
            expect(pathOf(second)).toBe('/works');

            // Symptom 2: a tab in another Organization keeps it. A bare path
            // reached from that tab's page (a redirect or a link that lost
            // its prefix) stays in the tab's Organization, not the saved one.
            await second.goto(`/org/${alpha.slug}/dashboard`, { waitUntil: 'domcontentloaded' });
            await second.goto('/works', {
                waitUntil: 'domcontentloaded',
                referer: `${origin}/org/${alpha.slug}/dashboard`,
            });
            expect(pathOf(second)).toBe(`/org/${alpha.slug}/works`);
            // Visiting it did not change the selection.
            expect(await savedSelection(request, token)).toBe(beta.slug);
            await second.close();

            // Back to the personal workspace from the menu's first row: it
            // stays personal and new tabs follow.
            await openWorkspaceSwitcher(page);
            await page.getByTestId('workspace-switcher-personal').click();
            await page.waitForURL((url) => url.pathname === '/dashboard', { timeout: 90_000 });
            await expect(page.getByRole('button', { name: 'Switch Organization' })).toBeVisible();
            expect(pathOf(page)).toBe('/dashboard');
            expect(await savedSelection(request, token)).toBeNull();

            const third = await context.newPage();
            await third.goto('/', { waitUntil: 'domcontentloaded' });
            expect(pathOf(third)).toBe('/');
            await third.close();
        } finally {
            await context.close();
        }
    });

    test('links inside an Organization keep the tab in that Organization', async ({
        browser,
        request,
        baseURL,
    }) => {
        test.setTimeout(150_000);
        const { context, page, alpha } = await signInWithTwoOrganizations(browser, request);
        try {
            await gotoDashboardWithSwitcher(page, baseURL, `/org/${alpha.slug}/settings`);
            expect(pathOf(page)).toBe(`/org/${alpha.slug}/settings`);

            // The settings navigation used a link that dropped the prefix.
            const security = page.locator('a[href$="/settings/security"]').first();
            await expect(security).toHaveAttribute('href', `/org/${alpha.slug}/settings/security`);
            await security.click();
            await page.waitForURL(
                (url) => url.pathname === `/org/${alpha.slug}/settings/security`,
                {
                    timeout: 90_000,
                },
            );
            await expect(page.getByTestId('workspace-switcher-label')).toHaveText(
                alpha.displayName,
            );
        } finally {
            await context.close();
        }
    });
});
