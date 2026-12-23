import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ApiKeyListItem } from '@/lib/api/api-keys';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/api-keys', () => ({ createApiKey: vi.fn(), revokeApiKey: vi.fn() }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('@/components/ui/show-datetime', () => ({
    SHORT_DATE: {},
    useDateTimeText: () => () => '',
}));

import { ApiKeysSettings } from './ApiKeysSettings';

const KEY = {
    id: 'k-1',
    name: 'Garden import',
    keyPrefix: 'ew_live_ab',
    createdAt: '2026-12-01T10:00:00.000Z',
    lastUsedAt: null,
    expiresAt: null,
} as unknown as ApiKeyListItem;

describe('ApiKeysSettings: a table wider than the page', () => {
    it('scrolls in its own box, so the button that revokes a key stays reachable', () => {
        render(<ApiKeysSettings initialKeys={[KEY]} />);
        const box = screen.getByRole('table').parentElement;
        expect(box).toHaveClass('overflow-x-auto');
        expect(box).not.toHaveClass('overflow-hidden');
    });
});
