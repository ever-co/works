import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps, ReactNode } from 'react';
import messages from '../../../../../messages/en.json';

/** A build that waits for a value leads to the card where the value is set. */

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import { AppBuildBlockedNotice } from './AppBuildBlockedNotice';

type Build = ComponentProps<typeof AppBuildBlockedNotice>['build'];

function renderNotice(build: Build, canEdit = true) {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <AppBuildBlockedNotice workId="w1" build={build} canEdit={canEdit} />
        </NextIntlClientProvider>,
    );
}

describe('AppBuildBlockedNotice', () => {
    afterEach(() => cleanup());

    it('leads to the first missing value on the Deploy page and lists all of them', () => {
        renderNotice({
            blockedReason: 'missingBuildValues',
            blockedDetail: { names: ['DATABASE_URL', 'LICENSE_KEY'] },
        });

        expect(
            screen.getByText('Waiting for 2 build values: DATABASE_URL, LICENSE_KEY'),
        ).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Set it' })).toHaveAttribute(
            'href',
            '/works/w1/deploy?name=DATABASE_URL#environment',
        );
    });

    it('leads to the Environment card when no value is named', () => {
        renderNotice({ blockedReason: 'tooManyBuildValues', blockedDetail: { count: 51 } });

        expect(screen.getByRole('link', { name: 'Open Environment' })).toHaveAttribute(
            'href',
            '/works/w1/deploy#environment',
        );
    });

    it.each([
        ['Set it', { blockedReason: 'missingBuildValues', blockedDetail: { names: ['A'] } }],
        ['Open Environment', { blockedReason: 'tooManyBuildValues', blockedDetail: { count: 51 } }],
    ] satisfies [string, Build][])(
        'says who can go on instead of leading a Viewer to a page that does not open (%s)',
        (label, build) => {
            renderNotice(build, false);

            expect(screen.queryByRole('link')).toBeNull();
            expect(screen.getByRole('button', { name: label })).toBeDisabled();
            expect(screen.getByText('You need edit access to do this.')).toBeInTheDocument();
        },
    );

    it.each(['DATABASE URL', 'A&next=/evil', '<b>', ''])(
        'puts nothing but a name into the address (%s)',
        (name) => {
            renderNotice({
                blockedReason: 'missingBuildValues',
                blockedDetail: { names: [name] },
            });
            expect(screen.getByRole('link', { name: 'Set it' })).toHaveAttribute(
                'href',
                '/works/w1/deploy#environment',
            );
        },
    );
});
