import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import type { InboundTriggerFireView, InboundTriggerView } from '@/lib/api/inbound-triggers';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('@/app/actions/dashboard/inbound-triggers', () => ({
    fireNowInboundTriggerAction: vi.fn(),
    listInboundTriggerFiresAction: vi.fn(),
    pauseInboundTriggerAction: vi.fn(),
    resumeInboundTriggerAction: vi.fn(),
    rotateInboundTriggerSecretAction: vi.fn(),
}));
vi.mock('@/lib/hooks/use-answer-of', () => ({ useAnswerOf: () => vi.fn() }));
vi.mock('@/lib/hooks/use-lost-start-toast', () => ({ useLostStartToast: () => vi.fn() }));
vi.mock('@/components/activity-log/ActivityTimestamp', () => ({ ActivityTimestamp: () => null }));

import { TriggerDetailClient } from './TriggerDetailClient';

function fires(count: number): InboundTriggerFireView[] {
    return Array.from({ length: count }, (_, index) => ({
        id: `fire-${index}`,
        origin: 'webhook',
        status: 'done',
        reason: null,
        taskId: `task-${index}`,
        firedAt: '2026-09-09T12:00:00.000Z',
    }));
}

function show(fireCount: number, showOnBoard: boolean) {
    const trigger = {
        id: 'form',
        name: 'Contact form',
        description: null,
        kind: 'webhook',
        status: 'active',
        sourceType: 'webhook',
        mode: 'single-task',
        showOnBoard,
        defaultVariables: null,
        lastFiredAt: null,
        rotatedAt: null,
        fireCount,
    } as InboundTriggerView;
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <TriggerDetailClient
                trigger={trigger}
                initialFires={fires(fireCount)}
                apiBaseUrl="https://api.example.com"
            />
        </NextIntlClientProvider>,
    );
}

const olderTasks = () => screen.queryByTestId('trigger-older-tasks');

describe('TriggerDetailClient, the Tasks that left the list of fires', () => {
    it('says where they are when the list is full and the trigger hides them', () => {
        show(50, false);

        expect(olderTasks()).toHaveAttribute('href', '/tasks?hidden=1');
        expect(olderTasks()).toHaveTextContent(
            'Older Tasks are on the Tasks page with “Show trigger Tasks” switched on.',
        );
    });

    it('says nothing while every fire is on the list', () => {
        show(49, false);
        expect(olderTasks()).toBeNull();
    });

    it('says nothing when the trigger shows its Tasks on the board', () => {
        show(50, true);
        expect(olderTasks()).toBeNull();
    });
});
