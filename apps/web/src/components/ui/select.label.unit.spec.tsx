import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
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
