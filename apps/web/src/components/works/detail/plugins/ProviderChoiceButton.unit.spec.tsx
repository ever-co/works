import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProviderChoiceButton } from './ProviderChoiceButton';

it('keeps the start of a cut provider name on a right-to-left page', () => {
    render(
        <ProviderChoiceButton
            name="Ever Works PgVector Store"
            isActive={false}
            nameClassName="max-w-36 truncate"
            onSelect={vi.fn()}
        />,
    );

    expect(screen.getByText('Ever Works PgVector Store')).toHaveAttribute('dir', 'auto');
});
