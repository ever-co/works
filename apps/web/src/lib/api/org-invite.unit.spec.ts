import { describe, expect, it } from 'vitest';
import { classifyOrgInviteError } from './org-invite';

/**
 * The reason the invitation page gives when its link does not work. A link copied without its
 * end is the common case: the API refuses its token on length with a 400 `invalid_token`, before
 * any lookup, and the page must not tell that reader to try the same link again later.
 */
describe('classifyOrgInviteError', () => {
    it('reads a link cut short as an invitation that is not found', () => {
        expect(classifyOrgInviteError(new Error('invalid_token'))).toBe('invitation_not_found');
    });

    it('keeps a named invitation code ahead of the length check', () => {
        const message = 'invitation_expired, invalid_token';
        expect(classifyOrgInviteError(new Error(message))).toBe('invitation_expired');
    });

    it('still answers unknown for an error that names no invitation code', () => {
        expect(classifyOrgInviteError(new Error('Bad Request'))).toBe('unknown');
    });
});
