import { User, Work } from '@ever-works/agent/entities';
import type { EmailLocale } from '../mail/email-locale';

export abstract class BaseUserEvent {
    public abstract user: User;
}

export class MemberInvitedEvent {
    static EVENT_NAME = 'work.member_invited';

    constructor(
        public invitee: User,
        public inviter: User,
        public work: Work,
        public role: string,
        public workUrl: string,
    ) {}
}

/**
 * Fired when a tokenised WorkInvitation is created. Email sender uses
 * `claimUrl` (path-style: app.ever.works/claim/<token>). The raw token
 * never leaves the issuing controller — it's embedded in the URL only.
 */
export class WorkInvitationIssuedEvent {
    static EVENT_NAME = 'work.invitation_issued';

    constructor(
        public inviter: User,
        public work: Work,
        public role: string,
        public claimUrl: string,
        /** Recipient email — null only for operator-deliver flows. */
        public recipientEmail: string | null,
        public expiresAt: Date,
        /** owner-claim only: provider login that must match at accept. */
        public expectedProviderUsername: string | null,
        /** The language stored for the account at the recipient's address; none means English. */
        public recipientLocale: string | null = null,
    ) {}
}

export class UserCreatedEvent extends BaseUserEvent {
    static EVENT_NAME = 'user.created';

    constructor(
        public user: User,
        public confirmationToken: string,
        public confirmationUrl: string,
    ) {
        super();
    }
}

export class UserForgotPasswordEvent extends BaseUserEvent {
    static EVENT_NAME = 'user.forgot_password';

    constructor(
        public user: User,
        public resetToken: string,
        public resetUrl: string,
        public expiresIn?: string, // e.g. '1 hour'
        /** The same length of time in minutes, for an e-mail written in another language. */
        public expiresInMinutes?: number,
        /** The language of the page the request came from, used when the person has none stored. */
        public requestLocale?: EmailLocale | null,
    ) {
        super();
    }
}

/**
 * 1f — Magic-link issuance. The raw token is the link the user clicks;
 * it never appears in any other surface (logs, response body, etc.).
 * The mail listener stitches it into a verifiable URL and emails it.
 */
export class UserMagicLinkRequestedEvent extends BaseUserEvent {
    static EVENT_NAME = 'user.magic_link_requested';

    constructor(
        public user: User,
        public magicLinkToken: string,
        public magicLinkUrl: string,
        public expiresIn?: string, // e.g. '15 minutes'
        /** The same length of time in minutes, for an e-mail written in another language. */
        public expiresInMinutes?: number,
        /** The language of the page the request came from, used when the person has none stored. */
        public requestLocale?: EmailLocale | null,
    ) {
        super();
    }
}

export class UserPasswordChangedEvent extends BaseUserEvent {
    static EVENT_NAME = 'user.password_changed';

    constructor(
        public user: User,
        public changedAt: Date,
        public ipAddress?: string,
        public location?: string,
        public device?: string,
        public browser?: string,
        public secureAccountUrl?: string,
    ) {
        super();
    }
}

export class UserConfirmedEvent extends BaseUserEvent {
    static EVENT_NAME = 'user.confirmed';

    constructor(
        public user: User,
        public dashboardUrl?: string,
    ) {
        super();
    }
}

export class UserNewDeviceLoginEvent extends BaseUserEvent {
    static EVENT_NAME = 'user.new_device_login';

    constructor(
        public user: User,
        public loginTime: Date,
        public device: string,
        public browser: string,
        public location: string,
        public ipAddress: string,
        public verifyToken: string,
        public verifyUrl?: string,
        public secureAccountUrl?: string,
    ) {
        super();
    }
}

export class UserAccountDeletionEvent extends BaseUserEvent {
    static EVENT_NAME = 'user.delete_account';

    constructor(
        public user: User,
        public deleteToken: string,
        public deleteUrl?: string,
        public keepAccountUrl?: string,
        public expiresIn?: string,
    ) {
        super();
    }
}
