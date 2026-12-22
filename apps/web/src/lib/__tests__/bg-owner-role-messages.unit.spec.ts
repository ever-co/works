import { describe, expect, it } from 'vitest';
import { readLocaleBundle } from './locale-messages';

/**
 * The Bulgarian Work pages named a Work's owner with the Russian word "Владелец", while the Work
 * card and the schedules table already say "Собственик". Every place that shows the owner role
 * must use the Work card's word.
 */
const OWNER_ROLE_PATHS = [
    'dashboard.workDetail.role.owner',
    'dashboard.workDetail.members.roles.owner',
    'dashboard.workDetail.info.role.owner',
    'dashboard.schedules.columns.owner',
] as const;

const OWNER_CLAIM_PATH = 'dashboard.workDetail.members.invite.ownerClaim.label';

type Tree = { [key: string]: string | Tree };

function at(root: Tree, path: string): string | Tree | undefined {
    let node: string | Tree | undefined = root;
    for (const key of path.split('.')) {
        if (node === undefined || typeof node === 'string') {
            return undefined;
        }
        node = node[key];
    }
    return node;
}

const bg = readLocaleBundle('bg') as Tree;
const ownerWord = at(bg, 'dashboard.workCard.role.owner');

describe('Bulgarian owner role', () => {
    it('reads the Work card word', () => {
        expect(ownerWord).toBe('Собственик');
    });

    it.each(OWNER_ROLE_PATHS)('uses the Work card word at %s', (path) => {
        expect(at(bg, path)).toBe(ownerWord);
    });

    it('uses the Work card word in the ownership transfer choice', () => {
        expect(at(bg, OWNER_CLAIM_PATH)).toBe(`${ownerWord} (прехвърляне)`);
    });

    it('has no Russian owner word left', () => {
        expect(JSON.stringify(bg)).not.toContain('Владелец');
    });
});
