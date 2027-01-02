import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Select } from './select';

afterEach(cleanup);

describe('Select trigger label', () => {
    it('leaves room under the line so descenders are not cut off', () => {
        render(
            <Select value="all">
                <option value="all">الكل</option>
                <option value="pending">Pending</option>
            </Select>,
        );

        const label = screen.getByText('الكل');
        expect(label).toHaveClass('truncate');
        expect(label).toHaveClass('leading-normal');
        expect(label).not.toHaveClass('leading-none');
    });
});

describe('Select options', () => {
    it('writes the whole text of a choice, on two lines when the list is narrow', () => {
        const german = 'Lokaler Runner (Cloud als Ausweichoption erlaubt)';
        render(
            <Select value="cloud">
                <option value="cloud">Cloud</option>
                <option value="local">{german}</option>
            </Select>,
        );
        fireEvent.click(screen.getByText('Cloud'));

        const choice = screen.getByText(german);
        expect(choice).toHaveClass('break-words');
        expect(choice).not.toHaveClass('truncate');
    });
});
