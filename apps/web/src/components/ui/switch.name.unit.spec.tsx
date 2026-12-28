import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Switch } from './switch';

afterEach(cleanup);

describe('the name of a switch', () => {
    it('is its visible label', () => {
        render(<Switch checked label="Email me" />);

        expect(screen.getByRole('switch', { name: 'Email me' })).toBeChecked();
    });

    it('is the hidden name where no label is shown', () => {
        render(<Switch aria-label="Pause every schedule" />);

        expect(screen.getByRole('switch', { name: 'Pause every schedule' })).not.toBeChecked();
    });

    it('prefers the hidden name when both are given', () => {
        render(<Switch label="On" aria-label="Research about you" />);

        expect(screen.getByRole('switch', { name: 'Research about you' })).toBeInTheDocument();
    });
});
