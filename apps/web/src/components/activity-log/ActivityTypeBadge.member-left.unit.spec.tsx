import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ActivityTypeBadge } from './ActivityTypeBadge';

it('draws a member who left in the colour of a removed member', () => {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <ActivityTypeBadge actionType="member_left" />
            <ActivityTypeBadge actionType="member_removed" />
        </NextIntlClientProvider>,
    );

    const left = screen.getByText('Member Left');
    const removed = screen.getByText('Member Removed');
    expect(left.className).toBe(removed.className);
});
