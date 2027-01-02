import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { WindowButton } from './WindowButton';

const FILL = 'bg-button-primary';

describe('WindowButton', () => {
    it('fills the chosen window alone, so it is told apart from the others', () => {
        render(
            <>
                <WindowButton isChosen={false} testId="week" onClick={vi.fn()}>
                    7d
                </WindowButton>
                <WindowButton isChosen testId="month" onClick={vi.fn()}>
                    30d
                </WindowButton>
            </>,
        );

        const week = screen.getByTestId('week');
        const month = screen.getByTestId('month');
        expect(month).toHaveClass(FILL);
        expect(month).toHaveAttribute('aria-pressed', 'true');
        expect(week).not.toHaveClass(FILL);
        expect(week).toHaveAttribute('aria-pressed', 'false');
    });
});
