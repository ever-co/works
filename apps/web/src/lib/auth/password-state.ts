import type { UserProfile } from '@/lib/api/auth';

/**
 * What Settings, Security can offer about the password: change it (`set`), choose a first one
 * over a link sent by e-mail (`missing`), save the `temporary` account first, or nothing (`demo`).
 */
export type PasswordState = 'set' | 'missing' | 'temporary' | 'demo';

type PasswordProfile = Pick<
    UserProfile,
    'hasPassword' | 'isAnonymous' | 'registrationProvider' | 'demo'
>;

/** Only an explicit `false` counts: an API that does not say keeps the form as it was. */
export function passwordStateOf(profile: PasswordProfile): PasswordState {
    if (profile.hasPassword !== false) return 'set';
    if (profile.demo || profile.registrationProvider === 'demo') return 'demo';
    if (profile.isAnonymous === true) return 'temporary';
    return 'missing';
}
