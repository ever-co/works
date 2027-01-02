import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HelperPill } from './HelperPill';

function TestIcon({ className }: { className?: string }) {
    return <svg data-testid="icon" className={className} />;
}

describe('HelperPill', () => {
    it('keeps the size of its icon when a long text wraps on a phone', () => {
        render(
            <HelperPill tone="alert" icon={TestIcon}>
                Der Zeitplan kann nicht starten, weil kein KI-Anbieter verbunden ist.
            </HelperPill>,
        );

        expect(screen.getByTestId('icon').classList.contains('shrink-0')).toBe(true);
    });
});
