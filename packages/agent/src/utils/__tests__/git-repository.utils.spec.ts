import type { GitRepository } from '@ever-works/plugin';
import {
    assertContentRepositoryTarget,
    assertCreatedRepositoryTarget,
} from '../git-repository.utils';

const makeRepo = (overrides: Partial<GitRepository> = {}): GitRepository =>
    ({
        owner: 'alice',
        name: 'my-app',
        fullName: 'alice/my-app',
        ...overrides,
    }) as GitRepository;

describe('assertCreatedRepositoryTarget', () => {
    it('returns the repo verbatim when owner and name both match', () => {
        const repo = makeRepo();
        expect(assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Website repo')).toBe(repo);
    });

    it('throws an Error when owner mismatches expected', () => {
        const repo = makeRepo({ owner: 'bob', fullName: 'bob/my-app' });
        expect(() =>
            assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Website repo'),
        ).toThrow(Error);
    });

    it('throws an Error when name mismatches expected', () => {
        const repo = makeRepo({ name: 'other-app', fullName: 'alice/other-app' });
        expect(() =>
            assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Website repo'),
        ).toThrow(Error);
    });

    it('throws an Error when both owner and name mismatch', () => {
        const repo = makeRepo({ owner: 'bob', name: 'other', fullName: 'bob/other' });
        expect(() => assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Data repo')).toThrow(
            Error,
        );
    });

    it('error message contains the contextLabel verbatim', () => {
        const repo = makeRepo({ owner: 'bob', fullName: 'bob/my-app' });
        try {
            assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Website repo');
            fail('should have thrown');
        } catch (err) {
            expect((err as Error).message).toContain('Website repo');
        }
    });

    it('error message includes the actual fullName from the createdRepository', () => {
        const repo = makeRepo({ owner: 'bob', fullName: 'bob/my-app' });
        try {
            assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Website repo');
            fail('should have thrown');
        } catch (err) {
            expect((err as Error).message).toContain('bob/my-app');
        }
    });

    it('error message includes the expected "owner/name" form (not just owner or name)', () => {
        const repo = makeRepo({ owner: 'bob', fullName: 'bob/my-app' });
        try {
            assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Website repo');
            fail('should have thrown');
        } catch (err) {
            expect((err as Error).message).toContain('alice/my-app');
        }
    });

    it('error message includes the user-facing diagnosis copy', () => {
        // Pinned literally because the final sentence is shown to operators when
        // a deploy lands in the wrong account; rewording it should be deliberate.
        const repo = makeRepo({ owner: 'bob', fullName: 'bob/my-app' });
        try {
            assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Website repo');
            fail('should have thrown');
        } catch (err) {
            expect((err as Error).message).toContain(
                'This usually means the connected Git account does not match the work owner.',
            );
        }
    });

    it('does NOT trim or normalize owner/name (case-sensitive equality)', () => {
        // Pinned: GitHub treats 'Alice' and 'alice' as the same owner via case-
        // insensitive lookup, but the assertion here is strict equality. If a
        // future refactor decides to normalise case, it should be deliberate.
        const repo = makeRepo({ owner: 'Alice', fullName: 'Alice/my-app' });
        expect(() =>
            assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'Website repo'),
        ).toThrow(Error);
    });

    it('happy path returns the SAME object reference (no defensive copy)', () => {
        const repo = makeRepo();
        const result = assertCreatedRepositoryTarget(repo, 'alice', 'my-app', 'ctx');
        expect(result).toBe(repo); // toBe (identity), not toEqual
    });
});

describe('assertContentRepositoryTarget', () => {
    const check = (repo: GitRepository) =>
        assertContentRepositoryTarget(repo, 'alice', 'my-app', 'Data repository');

    it('returns the repository when owner and name both match', () => {
        const repo = makeRepo();
        expect(check(repo)).toBe(repo);
    });

    it.each([
        ['renamed', { name: 'my-shop', movedFrom: 'alice/my-app' }, 'called alice/my-shop'],
        [
            'renamed when the answer has an id too',
            { id: '42', name: 'my-shop', movedFrom: 'alice/my-app' },
            'called alice/my-shop',
        ],
        ['renamed in capitals only', { name: 'My-App' }, 'called alice/My-App'],
    ])('says that a repository was %s', (_label, answer, words) => {
        expect(() => check(makeRepo(answer))).toThrow(
            `The data repository is now ${words}. Rename it back to my-app, then run it again.`,
        );
    });

    it('says that a repository was moved to another owner', () => {
        const repo = makeRepo({ owner: 'bakers', movedFrom: 'Alice/my-app' });
        expect(() => check(repo)).toThrow(
            'The data repository is now at bakers/my-app. Move it back to alice/my-app, then run it again.',
        );
    });

    it('does not call a repository renamed that the call has just made', () => {
        const repo = makeRepo({ id: '42', name: 'my-app-1', fullName: 'alice/my-app-1' });
        expect(() => check(repo)).toThrow('Data repository was created as alice/my-app-1');
    });

    it('still names a wrong account when the owner is another one', () => {
        const repo = makeRepo({ owner: 'bob', fullName: 'bob/my-app' });
        expect(() => check(repo)).toThrow('the connected Git account does not match');
    });

    it('names a wrong account when it is that account whose repository was renamed', () => {
        const repo = makeRepo({ owner: 'bob', name: 'my-shop', movedFrom: 'bob/my-app' });
        expect(() => check(repo)).toThrow('the connected Git account does not match');
    });
});
