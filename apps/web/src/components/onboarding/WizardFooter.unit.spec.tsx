import { screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { WizardFooter } from './WizardFooter';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

/** "Später einrichten" and "Weiter" beside "Zurück" and the step count are wider than a phone. */
it('puts the step count on a line of its own and wraps the buttons on a narrow screen', () => {
    renderInEnglish(
        <WizardFooter
            stepIndex={9}
            totalSteps={11}
            canGoBack
            nextLabel="Weiter"
            skipLabel="Später einrichten"
            showSkip
            showNext
            showRefresh={false}
            onBack={vi.fn()}
            onSkip={vi.fn()}
            onRefresh={vi.fn()}
            onNext={vi.fn()}
        />,
    );

    const progress = screen.getByText('Step 10 of 11');
    expect(progress).toHaveClass('w-full', 'lg:w-auto');
    expect(progress.parentElement).toHaveClass('flex-wrap');
    expect(screen.getByRole('button', { name: 'Weiter' }).parentElement).toHaveClass('flex-wrap');
});
