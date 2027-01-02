import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswer, press, type } from '@/lib/__tests__/lost-connection';

const preferences = vi.hoisted(() => ({ setNotificationQuietHours: vi.fn() }));

vi.mock('@/app/actions/notification-preferences', () => preferences);

import { QuietHoursRow } from './QuietHoursRow';

const texts = messages['notifications-v2'].preferences.quietHours;

afterEach(cleanup);

describe('quiet hours when the server never answers', () => {
    it('keeps the changed time and says that no answer came', async () => {
        preferences.setNotificationQuietHours.mockRejectedValue(lostConnection());
        const onChange = vi.fn();
        const quietHours = { start: '22:00', end: '07:00', timezone: 'Europe/Sofia' };
        renderInEnglish(<QuietHoursRow quietHours={quietHours} onChange={onChange} />);

        press(texts.change);
        type(screen.getByLabelText(texts.start), '23:30');
        press(texts.save);

        expect(await screen.findByText(noAnswer)).toBeTruthy();
        expect(screen.getByLabelText<HTMLInputElement>(texts.start).value).toBe('23:30');
        expect(onChange).not.toHaveBeenCalled();
    });
});
