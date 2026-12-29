import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import messages from '../../../messages/en.json';
import type { MissionActivityEntry } from '@/lib/api/missions';

/** The Mission page's Activity box: what a Mission did, in the texts of the English bundle. */

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

const getMissionActivityAction = vi.fn();
vi.mock('@/app/actions/dashboard/missions', () => ({
    getMissionActivityAction: (...args: unknown[]) => getMissionActivityAction(...args),
}));

import { MissionActivityPanel } from './MissionActivityPanel';

function event(
    id: string,
    actionType: string,
    details: MissionActivityEntry['details'] = {},
): MissionActivityEntry {
    return {
        id,
        actionType,
        status: 'completed',
        createdAt: '2026-12-21T09:00:00.000Z',
        details,
    };
}

function draw(props: { isOwner?: boolean; isScheduled?: boolean; version?: number } = {}) {
    const { isOwner = true, isScheduled = true, version = 0 } = props;
    return (
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <MissionActivityPanel
                missionId="m1"
                isOwner={isOwner}
                isScheduled={isScheduled}
                version={version}
            />
        </NextIntlClientProvider>
    );
}

beforeEach(() => vi.clearAllMocks());

describe('MissionActivityPanel', () => {
    it('tells what the Mission did, newest first', async () => {
        getMissionActivityAction.mockResolvedValue({
            data: [
                event('5', 'mission_failed', { message: 'No AI provider is connected.' }),
                event('4', 'mission_tick_capped', { outstanding: 20, cap: 20 }),
                event('3', 'mission_tick', { outcome: 'spawned', ideasCreated: 3, tasksFiled: 2 }),
                event('2', 'idea_generated', { count: 3 }),
                event('1', 'mission_created'),
            ],
            meta: { total: 5 },
        });

        render(draw());

        const rows = await screen.findAllByTestId('mission-activity-row');
        expect(within(rows[0]).getByText('The run failed and the Mission stopped')).toBeTruthy();
        expect(within(rows[0]).getByText('No AI provider is connected.')).toBeTruthy();
        expect(
            within(rows[1]).getByText(
                'No new Ideas: the limit of open Ideas is reached (20 of 20)',
            ),
        ).toBeTruthy();
        expect(within(rows[2]).getByText('Ran on its schedule')).toBeTruthy();
        expect(within(rows[2]).getByText('2 Tasks filed')).toBeTruthy();
        expect(within(rows[3]).getByText('3 new Ideas')).toBeTruthy();
        expect(within(rows[4]).getByText('Mission created')).toBeTruthy();
        expect(screen.queryByText('Show more')).toBeNull();
    });

    it('names no schedule for the run of a one-time Mission', async () => {
        getMissionActivityAction.mockResolvedValue({
            data: [event('1', 'mission_tick', { outcome: 'tasks-filed', tasksFiled: 3 })],
            meta: { total: 1 },
        });

        render(draw({ isScheduled: false }));

        expect(await screen.findByText('3 Tasks filed')).toBeTruthy();
        expect(screen.queryByText('Ran on its schedule')).toBeNull();
    });

    describe('after the type of the Mission was changed', () => {
        async function titlesOf(
            events: MissionActivityEntry[],
            isScheduled: boolean,
        ): Promise<(string | null | undefined)[]> {
            getMissionActivityAction.mockResolvedValue({
                data: events,
                meta: { total: events.length },
            });
            render(draw({ isScheduled }));
            const rows = await screen.findAllByTestId('mission-activity-row');
            return rows.map((row) => row.querySelector('p')?.textContent);
        }

        it('keeps the runs of a one-time Mission that has a schedule now', async () => {
            const titles = await titlesOf(
                [
                    event('3', 'mission_tick', { outcome: 'tasks-filed', trigger: 'schedule' }),
                    event('2', 'mission_tick', { outcome: 'no-ideas', trigger: 'manual' }),
                    event('1', 'mission_tick', {
                        outcome: 'tasks-filed',
                        tasksFiled: 3,
                        trigger: 'manual',
                    }),
                ],
                true,
            );
            expect(titles).toEqual(['Ran on its schedule', 'Ran, no new Ideas', '3 Tasks filed']);
        });

        it('keeps the runs of a scheduled Mission that is one-time now', async () => {
            const titles = await titlesOf(
                [
                    event('2', 'mission_tick', { outcome: 'no-tasks', trigger: 'schedule' }),
                    event('1', 'mission_tick', { outcome: 'no-tasks' }),
                ],
                false,
            );
            expect(titles).toEqual(['Ran on its schedule, no new Tasks', 'Ran, no new Tasks']);
        });
    });

    it('adds the next page under the first and shows no event twice', async () => {
        getMissionActivityAction
            .mockResolvedValueOnce({
                data: [event('3', 'mission_paused'), event('2', 'mission_resumed')],
                meta: { total: 3 },
            })
            .mockResolvedValueOnce({
                data: [event('2', 'mission_resumed'), event('1', 'mission_created')],
                meta: { total: 3 },
            });
        render(draw());

        fireEvent.click(await screen.findByText('Show more'));

        await screen.findByText('Mission created');
        expect(getMissionActivityAction).toHaveBeenLastCalledWith('m1', 2);
        expect(screen.getAllByTestId('mission-activity-row')).toHaveLength(3);
        expect(screen.queryByText('Show more')).toBeNull();
    });

    it('says when nothing happened yet', async () => {
        getMissionActivityAction.mockResolvedValue({ data: [], meta: { total: 0 } });
        render(draw());
        expect(await screen.findByTestId('mission-activity-empty')).toBeTruthy();
    });

    it('offers another try after a failed read, and never calls it empty', async () => {
        getMissionActivityAction.mockRejectedValueOnce(new Error('503'));
        getMissionActivityAction.mockResolvedValueOnce({
            data: [event('1', 'mission_created')],
            meta: { total: 1 },
        });
        render(draw());

        await screen.findByRole('alert');
        expect(screen.queryByTestId('mission-activity-empty')).toBeNull();
        fireEvent.click(screen.getByText('Try again'));

        expect(await screen.findByText('Mission created')).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('reads again when the page did something new', async () => {
        getMissionActivityAction.mockResolvedValueOnce({
            data: [event('1', 'mission_created')],
            meta: { total: 1 },
        });
        getMissionActivityAction.mockResolvedValueOnce({
            data: [event('2', 'mission_paused'), event('1', 'mission_created')],
            meta: { total: 2 },
        });
        const { rerender } = render(draw());
        await screen.findByText('Mission created');

        rerender(draw({ version: 1 }));

        expect(await screen.findByText('Mission paused')).toBeTruthy();
    });

    it('asks the API nothing for a colleague who only may open the Mission', () => {
        render(draw({ isOwner: false }));
        expect(
            screen.getByText('Only the owner of this Mission can see its activity.'),
        ).toBeTruthy();
        expect(getMissionActivityAction).not.toHaveBeenCalled();
    });
});
