import { getCredentials } from '../commands/auth';
import { WEB_URL } from '../utils/constants';
import { chooseOrganization } from './organization-scope';

/** The address of a page in the web app, inside the organization the command works in. */
export async function webAddress(path: string): Promise<string> {
    const credentials = await getCredentials();
    const { slug } = chooseOrganization(credentials?.organization);
    const origin = WEB_URL.replace(/\/+$/, '');
    if (!slug) {
        return `${origin}${path}`;
    }
    return `${origin}/org/${slug}${path}`;
}
