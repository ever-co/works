import { describeAreaStrings } from './area-strings';

/**
 * The invitation to an organization (`orgInvite`), which people open from an e-mail, often
 * without an account, was written in English in its code. Every leaf must exist in each bundle
 * with its own text and keep the English placeholders, rich-text tags and format.
 */
describeAreaStrings({ name: 'organization invitation', root: 'orgInvite', leafCount: 29 });
