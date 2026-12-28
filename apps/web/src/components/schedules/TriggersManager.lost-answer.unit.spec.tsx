import { cleanup, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswer, press } from '@/lib/__tests__/lost-connection';

const listInboundTriggersAction = vi.hoisted(() => vi.fn());

vi.mock('@/app/actions/dashboard/inbound-triggers', () => ({ listInboundTriggersAction }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));

import { TriggersManager } from './TriggersManager';

const texts = messages.dashboard.triggers;
const TRIGGER = {
    id: 'trigger-1',
    name: 'Shop orders',
    description: null,
    status: 'active',
    lastFiredAt: null,
    createdAt: '2026-12-01T09:00:00.000Z',
};

afterEach(cleanup);

it('never says that there are no triggers when they could not be read', async () => {
    listInboundTriggersAction.mockRejectedValueOnce(lostConnection());
    listInboundTriggersAction.mockResolvedValueOnce({ success: true, data: [TRIGGER] });
    renderInEnglish(<TriggersManager />);

    expect(await screen.findByText(texts.toast.loadFailed)).toBeInTheDocument();
    expect(screen.getByText(noAnswer)).toBeInTheDocument();
    expect(screen.queryByText(texts.empty)).toBeNull();
    press(messages.errors.dashboard.tryAgain);

    expect(await screen.findByText(TRIGGER.name)).toBeInTheDocument();
    expect(screen.queryByText(texts.toast.loadFailed)).toBeNull();
});
