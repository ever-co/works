import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { GoalStatusPill } from '@/components/goals/GoalStatusPill';
import { MissionStatusPill } from '@/components/missions/MissionStatusPill';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { StatusPill } from './status-pill';
import { WorkAgentStatusPill } from './work-agent-status-pill';

function renderInGerman(children: ReactNode) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            {children}
        </NextIntlClientProvider>,
    );
}

describe('the status pills', () => {
    afterEach(cleanup);

    it('shows the status of a Mission in the language of the page', () => {
        renderInGerman(<MissionStatusPill status="paused" />);

        expect(screen.getByText('Pausiert')).toBeInTheDocument();
    });

    it('shows the status of a Goal in the language of the page', () => {
        renderInGerman(<GoalStatusPill status="completed" />);

        expect(screen.getByText('Abgeschlossen')).toBeInTheDocument();
    });

    it('shows the status of a build request in the language of the page', () => {
        renderInGerman(<WorkAgentStatusPill status="waiting-for-approval" />);

        expect(screen.getByText('Wartet auf Genehmigung')).toBeInTheDocument();
    });

    it('shows a status without a translation as it is stored', () => {
        renderInGerman(<StatusPill status="on-hold" labels={{ active: 'Aktiv' }} />);

        expect(screen.getByText('on hold')).toBeInTheDocument();
    });
});
