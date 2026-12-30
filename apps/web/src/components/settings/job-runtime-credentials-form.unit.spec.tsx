import type { ReactNode } from 'react';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { upsertJobRuntimeConfigAction } from '@/app/actions/settings/job-runtime';
import type {
    TenantJobRuntimeConfigResponse,
    TenantJobRuntimeProviderId,
} from '@/lib/api/tenant-job-runtime';
import { JobRuntimeCredentialsForm, useCredentialFieldList } from './JobRuntimeCredentialsForm';
import { JobRuntimeSettings } from './JobRuntimeSettings';
import {
    JOB_RUNTIME_CREDENTIAL_SCHEMAS,
    JOB_RUNTIME_PROVIDER_MODE_BANNERS,
    PROVIDERS_WITHOUT_CREDENTIALS,
} from './job-runtime-schemas';

/**
 * The Job runtime page and its credentials form wrote their texts in English in their code. They
 * are rendered on a German page here.
 */

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock('@/app/actions/settings/job-runtime', () => ({
    forceInvalidateJobRuntimeAction: vi.fn(),
    revertJobRuntimeToInheritAction: vi.fn(),
    rotateJobRuntimeAction: vi.fn(),
    upsertJobRuntimeConfigAction: vi.fn(),
}));

type Messages = Record<string, unknown>;

const PROVIDERS = Object.keys(JOB_RUNTIME_CREDENTIAL_SCHEMAS) as TenantJobRuntimeProviderId[];

/** Field names the provider's own console shows, so every language keeps them. */
const CONSOLE_NAMES = new Set([
    'Redis URL',
    'Temporal namespace',
    'Inngest event key',
    'Inngest signing key',
]);

function jobRuntimeTexts(
    messages: Messages,
): Record<string, Record<string, Record<string, string>>> {
    const dashboard = messages.dashboard as Messages;
    const settings = dashboard.settings as Messages;
    return settings.jobRuntime as Record<string, Record<string, Record<string, string>>>;
}

function withLocale(ui: ReactNode, locale: string, messages: Messages) {
    return (
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
            {ui}
        </NextIntlClientProvider>
    );
}

function renderForm(providerId: TenantJobRuntimeProviderId, messages: Messages, locale = 'de') {
    const form = (
        <JobRuntimeCredentialsForm
            providerId={providerId}
            mode="byo"
            values={{}}
            onChange={vi.fn()}
        />
    );
    return render(withLocale(form, locale, messages));
}

function savedConfig(
    providerId: TenantJobRuntimeProviderId,
    mode: TenantJobRuntimeConfigResponse['mode'],
): TenantJobRuntimeConfigResponse {
    return {
        tenantId: 'tenant-1',
        providerId,
        mode,
        hasCredentials: false,
        credentialsSecretRefRedacted: null,
        credentialVersion: null,
        enabled: true,
        createdBy: null,
        createdAt: null,
        updatedAt: null,
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    toastError.mockClear();
});

describe('Job runtime credentials form', () => {
    const german = localeMessages('de');
    const germanTexts = jobRuntimeTexts(german);

    it('has an English text for every field and banner the code shows', () => {
        const englishTexts = jobRuntimeTexts(en);
        for (const providerId of PROVIDERS) {
            for (const field of JOB_RUNTIME_CREDENTIAL_SCHEMAS[providerId] ?? []) {
                expect(englishTexts[providerId].fields[`${field.name}Label`]).toBeTruthy();
                expect(englishTexts[providerId].fields[`${field.name}Helper`]).toBeTruthy();
            }
            const banners = JOB_RUNTIME_PROVIDER_MODE_BANNERS[providerId] ?? {};
            for (const mode of Object.keys(banners)) {
                expect(englishTexts[providerId].banner[mode]).toBeTruthy();
            }
        }
    });

    it.each(PROVIDERS)('shows the %s fields with German labels and help', (providerId) => {
        renderForm(providerId, german);

        for (const field of JOB_RUNTIME_CREDENTIAL_SCHEMAS[providerId] ?? []) {
            const label = germanTexts[providerId].fields[`${field.name}Label`];
            const help = germanTexts[providerId].fields[`${field.name}Helper`];
            expect(screen.getByText(label)).toBeTruthy();
            expect(screen.getByText(help)).toBeTruthy();
            expect(screen.queryByText(field.description)).toBeNull();
            if (!CONSOLE_NAMES.has(field.label)) {
                expect(screen.queryByText(field.label)).toBeNull();
            }
        }
    });

    it('shows the Trigger.dev mode banner in German', () => {
        renderForm('trigger', german);

        expect(screen.getByText(germanTexts.trigger.banner.byo)).toBeTruthy();
        expect(screen.queryByText(JOB_RUNTIME_PROVIDER_MODE_BANNERS.trigger?.byo ?? '')).toBeNull();
    });

    it('puts the long name of a setting below its label on a phone', () => {
        renderForm('pgboss', localeMessages('de'));

        const labelRow = screen.getByText('PGBOSS_CONNECTION_STRING').parentElement;
        expect(labelRow).toHaveClass('flex-wrap');
    });

    it('names the required mark and the reveal button in German', async () => {
        const user = userEvent.setup();
        renderForm('trigger', german);

        expect(screen.getAllByLabelText('erforderlich').length).toBeGreaterThan(0);
        const reveal = screen.getAllByRole('button', { name: 'Geheimnis anzeigen' });
        await user.click(reveal[0]);
        expect(screen.getAllByRole('button', { name: 'Geheimnis ausblenden' })).toHaveLength(1);
    });

    it('says in German that a provider has no known credential fields', () => {
        const { container } = renderForm('custom' as TenantJobRuntimeProviderId, german);

        expect(container.textContent).toContain(
            'Für den Anbieter custom sind keine Anmeldefelder bekannt.',
        );
        expect(container.querySelector('code')?.textContent).toBe('custom');
    });

    it('says in German that a provider takes no credentials from a tenant', () => {
        vi.spyOn(
            PROVIDERS_WITHOUT_CREDENTIALS as Set<TenantJobRuntimeProviderId>,
            'has',
        ).mockReturnValue(true);
        renderForm('node', german);

        expect(screen.getByText('Keine Anmeldedaten vom Mandanten')).toBeTruthy();
    });

    it('keeps the English of the schema for a field the messages do not hold yet', () => {
        const messages = structuredClone(en) as Messages;
        delete jobRuntimeTexts(messages).bullmq;
        renderForm('bullmq', messages, 'en');

        expect(screen.getByText('Redis URL')).toBeTruthy();
        expect(screen.getByText('Queue prefix')).toBeTruthy();
    });
});

describe('Missing credential fields', () => {
    it.each([
        ['de', 'Persönliches Zugriffstoken (PAT) und Projektreferenz'],
        ['ja', '個人アクセストークン (PAT)、プロジェクト参照'],
    ])('lists the labels a person sees in %s', (locale, expected) => {
        const messages = localeMessages(locale);
        const wrapper = ({ children }: { children: ReactNode }) =>
            withLocale(children, locale, messages);
        const { result } = renderHook(() => useCredentialFieldList('trigger'), { wrapper });

        expect(result.current(['accessToken', 'projectRef'])).toBe(expected);
    });

    it('names the empty fields by their German labels when saving', async () => {
        const user = userEvent.setup();
        const config = savedConfig('trigger', 'byo');
        const page = (
            <JobRuntimeSettings
                initialConfig={config}
                availableProviders={['trigger']}
                loadError={null}
            />
        );
        render(withLocale(page, 'de', localeMessages('de')));

        await user.type(screen.getByLabelText('Geheimnis-Verweis'), 'vault://example/runtime');
        await user.click(screen.getByRole('button', { name: 'Speichern' }));

        expect(toastError).toHaveBeenCalledWith(
            'Erforderliche Felder der Anmeldedaten sind leer: Persönliches Zugriffstoken (PAT), Geheimer Projektschlüssel und Projektreferenz',
        );
    });

    it('keeps the typed credentials when the connection is lost while saving', async () => {
        vi.mocked(upsertJobRuntimeConfigAction).mockRejectedValue(new TypeError('Failed to fetch'));
        const user = userEvent.setup();
        const page = (
            <JobRuntimeSettings
                initialConfig={savedConfig('bullmq', 'byo')}
                availableProviders={['bullmq']}
                loadError={null}
            />
        );
        render(withLocale(page, 'en', localeMessages('en')));

        await user.type(screen.getByLabelText('Secret pointer'), 'vault://example/runtime');
        const redisUrl = screen.getByPlaceholderText(
            JOB_RUNTIME_CREDENTIAL_SCHEMAS.bullmq[0].placeholder ?? '',
        );
        await user.type(redisUrl, 'redis://jobs.example.com');
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(
                'The server did not answer. Try again in a moment.',
            ),
        );
        expect(redisUrl).toHaveValue('redis://jobs.example.com');
        expect(screen.getByLabelText('Secret pointer')).toHaveValue('vault://example/runtime');
    });
});

describe('Job runtime page', () => {
    it('shows the inherit banner of the page in German', () => {
        const german = localeMessages('de');
        const config = savedConfig('trigger', 'inherit');
        const page = (
            <JobRuntimeSettings
                initialConfig={config}
                availableProviders={['trigger']}
                loadError={null}
            />
        );
        render(withLocale(page, 'de', german));

        expect(screen.getByText(jobRuntimeTexts(german).trigger.banner.inherit)).toBeTruthy();
    });

    it('names the Fleet nodes in German in the picker and its icon', () => {
        const config = savedConfig('node', 'inherit');
        const page = (
            <JobRuntimeSettings
                initialConfig={config}
                availableProviders={['node']}
                loadError={null}
            />
        );
        const { container } = render(withLocale(page, 'de', localeMessages('de')));

        expect(container.textContent).toContain('Fleet-Nodes');
        expect(container.textContent).not.toContain('Fleet nodes');
    });

    it.each([
        ['pgboss', 'pg-boss'],
        ['node', 'Fleet-Nodes'],
    ] as const)('names the saved %s provider by its name in the readout', (providerId, name) => {
        const config = savedConfig(providerId, 'byo');
        const page = (
            <JobRuntimeSettings
                initialConfig={config}
                availableProviders={[providerId]}
                loadError={null}
            />
        );
        render(withLocale(page, 'de', localeMessages('de')));

        const readoutLabel = screen.getByText('Aktiver Anbieter');

        expect(readoutLabel.nextElementSibling?.textContent).toBe(name);
    });
});
