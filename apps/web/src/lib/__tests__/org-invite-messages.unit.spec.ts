import { describeAreaStrings } from './area-strings';

/**
 * Two pages people open from an e-mail, often without an account: the invitation to an
 * organization (`orgInvite`) and the confirmation of an e-mail address (`emailAddressVerify`).
 * Both were written in English in their code. Every leaf must exist in each bundle with its own
 * text and keep the English placeholders, rich-text tags and format.
 */
describeAreaStrings({ name: 'organization invitation', root: 'orgInvite', leafCount: 29 });
describeAreaStrings({
    name: 'e-mail address confirmation',
    root: 'emailAddressVerify',
    leafCount: 7,
});
