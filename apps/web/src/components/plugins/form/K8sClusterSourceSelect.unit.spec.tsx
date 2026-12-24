import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeNames, readLocaleBundle } from '@/lib/__tests__/locale-messages';
import { fetchClusterSources } from '@/app/actions/plugins';
import { K8sClusterSourceSelect } from './K8sClusterSourceSelect';

vi.mock('@/app/actions/plugins', () => ({ fetchClusterSources: vi.fn() }));
vi.mock('@/components/ui/select', () => ({
    Select: ({ value, children }: { value: string; children: React.ReactNode }) => (
        <select value={value} onChange={() => {}}>
            {children}
        </select>
    ),
}));

const SOURCES = [
    {
        value: 'k8s-works-shared',
        label: 'Ever Works shared customer cluster',
        description: 'Ever Works shared customer cluster.',
    },
    { value: 'custom-kubeconfig', label: 'API name', description: 'API hint' },
    { value: 'a-later-source', label: 'A later source', description: 'Named by the API.' },
];

function show(locale: string, value: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={readLocaleBundle(locale)} timeZone="UTC">
            <K8sClusterSourceSelect value={value} onChange={() => {}} />
        </NextIntlClientProvider>,
    );
}

function textsOf(locale: string) {
    const bundle = readLocaleBundle(locale) as unknown as {
        dashboard: { plugins: { clusterSource: Record<string, string> } };
    };
    return bundle.dashboard.plugins.clusterSource;
}

beforeEach(() => {
    vi.mocked(fetchClusterSources).mockResolvedValue({ success: true, data: SOURCES });
});

describe('K8sClusterSourceSelect', () => {
    it.each(localeNames())('names the clusters in %s', async (locale) => {
        show(locale, 'custom-kubeconfig');
        const { shared, own, ownHint } = textsOf(locale);

        expect(await screen.findByText(ownHint)).toBeTruthy();
        expect(screen.getByRole('option', { name: shared })).toBeTruthy();
        expect(screen.getByRole('option', { name: own })).toBeTruthy();
        expect(screen.queryByText('API hint')).toBeNull();
    });

    it('keeps the name and the hint of a source it does not know', async () => {
        show('de', 'a-later-source');

        expect(await screen.findByText('Named by the API.')).toBeTruthy();
        expect(screen.getByRole('option', { name: 'A later source' })).toBeTruthy();
    });

    it('names the clusters when the API does not answer', async () => {
        vi.mocked(fetchClusterSources).mockRejectedValue(new TypeError('fetch failed'));
        show('de', '');

        const { shared } = textsOf('de');
        expect(await screen.findByRole('option', { name: shared })).toBeTruthy();
    });
});
