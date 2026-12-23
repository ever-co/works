import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';
import { CAPABILITY_LABELS, CATEGORY_LABELS } from '@/lib/utils/plugin-category-icons';
import { usePluginNames, type PluginNames } from './use-plugin-names';

function namesIn(locale: string): PluginNames {
    function Wrapper({ children }: { children: ReactNode }) {
        return (
            <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
                {children}
            </NextIntlClientProvider>
        );
    }
    return renderHook(() => usePluginNames(), { wrapper: Wrapper }).result.current;
}

describe('usePluginNames', () => {
    it('names categories, capabilities and paid use in the language of the page', () => {
        const names = namesIn('de');
        expect(names.categoryName('ai-provider')).toBe('KI-Anbieter');
        expect(names.capabilityName('vector-store')).toBe('Vektorspeicher');
        expect(names.usageName('ai')).toBe('KI');
        expect(names.usageName('notification_channel')).toBe('Benachrichtigungskanal');
    });

    it('keeps the English names as they were', () => {
        const names = namesIn('en');
        for (const [category, label] of Object.entries(CATEGORY_LABELS)) {
            expect(names.categoryName(category)).toBe(label);
        }
        const named = ['ai-provider', 'git-provider', 'presigned-put', 'app-dependency', 'build'];
        for (const capability of named) {
            expect(names.capabilityName(capability)).toBe(CAPABILITY_LABELS[capability]);
        }
        expect(names.capabilityName('job-runtime-enqueue')).toBe('Job Runtime Enqueue');
    });

    it('names the service of a connector and of a notification channel', () => {
        const names = namesIn('de');
        expect(names.capabilityName('connector-slack')).toBe('Konnektor Slack');
        expect(names.capabilityName('notification-channel-discord')).toBe(
            'Benachrichtigungskanal Discord',
        );
        expect(names.categoryName('connector-slack')).toBe('Konnektor Slack');
        expect(namesIn('nl').capabilityName('connector-slack')).toBe('Slack-connector');
    });

    it.each(localeNames())('names each kind of paid use in %s', (locale) => {
        const names = namesIn(locale);
        const usages = [
            'ai',
            'mcp',
            'search',
            'screenshot',
            'extractor',
            'email',
            'metrics',
            'build',
        ];
        for (const usage of usages) {
            expect(names.usageName(usage)).not.toBe(usage);
            expect(names.usageName(usage)).not.toContain('dashboard.');
        }
    });

    it('shows what no language names yet as it came', () => {
        const names = namesIn('de');
        expect(names.categoryName('quantum-relay')).toBe('Quantum Relay');
        expect(names.capabilityName('quantum-relay')).toBe('Quantum Relay');
        expect(names.usageName('quantum_relay')).toBe('quantum_relay');
    });
});
