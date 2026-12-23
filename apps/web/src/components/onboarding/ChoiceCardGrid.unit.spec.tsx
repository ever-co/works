import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderInEnglish as render } from '@/lib/__tests__/english-texts';
import { ChoiceCardGrid } from './ChoiceCardGrid';

const CARD = {
    choice: 'openrouter',
    title: 'OpenRouter',
    description: 'd',
    default: false,
    available: true,
    badges: [],
};

describe('ChoiceCardGrid', () => {
    it('puts three cards in a row only when there is room beside the step list', () => {
        render(
            <ChoiceCardGrid
                cards={[CARD]}
                selected="openrouter"
                columns={3}
                onSelect={() => undefined}
            />,
        );
        const grid = screen.getByRole('button', { name: /openrouter/i }).parentElement;

        expect(grid).toHaveClass('sm:grid-cols-2', 'lg:grid-cols-3');
        expect(grid).not.toHaveClass('sm:grid-cols-3');
    });
});
