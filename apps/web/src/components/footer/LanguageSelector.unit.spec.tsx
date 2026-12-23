import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const replaceMock = vi.hoisted(() => vi.fn());
const rememberLanguageMock = vi.hoisted(() => vi.fn());

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ replace: replaceMock }),
    usePathname: () => '/works',
}));

vi.mock('@/app/actions/language', () => ({ rememberLanguage: rememberLanguageMock }));

vi.mock('next/image', () => ({ default: () => null }));

vi.mock('@/components/ui/dropdown-menu', () => {
    const Passthrough = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
    const Item = ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => (
        <button type="button" onClick={onClick}>
            {children}
        </button>
    );
    return {
        DropdownMenu: Passthrough,
        DropdownMenuContent: Passthrough,
        DropdownMenuItem: Item,
        DropdownMenuTrigger: Passthrough,
    };
});

import { LanguageSelector } from './LanguageSelector';

beforeEach(() => {
    replaceMock.mockReset();
    rememberLanguageMock.mockReset();
    rememberLanguageMock.mockResolvedValue(undefined);
});

describe('LanguageSelector', () => {
    it('switches the page and keeps the language on the account', () => {
        render(<LanguageSelector />);
        fireEvent.click(screen.getByRole('button', { name: 'De' }));
        expect(replaceMock).toHaveBeenCalledWith('/works', { locale: 'de' });
        expect(rememberLanguageMock).toHaveBeenCalledWith('de');
    });

    it('switches the page even when keeping the language fails', async () => {
        rememberLanguageMock.mockRejectedValue(new Error('offline'));
        render(<LanguageSelector />);
        fireEvent.click(screen.getByRole('button', { name: 'Ja' }));
        expect(replaceMock).toHaveBeenCalledWith('/works', { locale: 'ja' });
        await Promise.resolve();
    });
});
