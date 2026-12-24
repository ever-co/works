import {
    ChatAuthorNames,
    chatAuthorNamesFrom,
    looksLikeEmailAddress,
    personDisplayName,
} from './task-chat-author-names';

describe('personDisplayName', () => {
    it('takes the display name, else the username', () => {
        expect(personDisplayName({ displayName: 'Lena Hart', username: 'lena.hart' })).toBe(
            'Lena Hart',
        );
        expect(personDisplayName({ displayName: '  ', username: 'lena.hart' })).toBe('lena.hart');
        expect(personDisplayName({ displayName: null, username: 'lena.hart' })).toBe('lena.hart');
    });

    it('never gives an e-mail address', () => {
        expect(personDisplayName({ displayName: 'lena@example.com', username: 'lena.hart' })).toBe(
            'lena.hart',
        );
        expect(
            personDisplayName({ displayName: null, username: 'lena@example.com' }),
        ).toBeUndefined();
    });
});

describe('looksLikeEmailAddress', () => {
    it('tells an e-mail address from a name', () => {
        expect(looksLikeEmailAddress('omar.vance@example.com')).toBe(true);
        expect(looksLikeEmailAddress('omar.vance')).toBe(false);
        expect(looksLikeEmailAddress('Omar @ the library')).toBe(false);
    });
});

describe('ChatAuthorNames', () => {
    function makeNames() {
        const sources = {
            findUser: jest.fn(async (id: string) => {
                if (id === 'u-lena') return { displayName: 'Lena Hart', username: 'lena.hart' };
                return null;
            }),
            findAgent: jest.fn(async (id: string) => {
                if (id === 'a-scout') return { name: 'Scout' };
                if (id === 'a-broken') throw new Error('database unavailable');
                return null;
            }),
        };
        return { names: new ChatAuthorNames(sources), sources };
    }

    it('names a person and an Agent, reading each author once', async () => {
        const { names, sources } = makeNames();

        expect(await names.nameOf('user', 'u-lena')).toBe('Lena Hart');
        expect(await names.nameOf('user', 'u-lena')).toBe('Lena Hart');
        expect(await names.nameOf('agent', 'a-scout')).toBe('Scout');
        expect(sources.findUser).toHaveBeenCalledTimes(1);
    });

    it('has no name for a line of the app, an integration, a deleted author or a failed read', async () => {
        const { names } = makeNames();

        expect(await names.nameOf('system', null)).toBeUndefined();
        expect(await names.nameOf('integration', 'i-1')).toBeUndefined();
        expect(await names.nameOf('user', 'u-gone')).toBeUndefined();
        expect(await names.nameOf('agent', 'a-broken')).toBeUndefined();
    });

    it('tells an author the account no longer has from one it cannot name', async () => {
        const { names, sources } = makeNames();
        sources.findUser.mockImplementation(async (id: string) => {
            if (id === 'u-mail') return { displayName: null, username: 'lena@example.com' };
            return null;
        });

        expect(await names.isGone('user', 'u-gone')).toBe(true);
        expect(await names.isGone('agent', 'a-gone')).toBe(true);
        expect(await names.isGone('user', 'u-mail')).toBe(false);
        expect(await names.isGone('agent', 'a-scout')).toBe(false);
        expect(await names.isGone('agent', 'a-broken')).toBe(false);
        expect(await names.isGone('integration', 'i-1')).toBe(false);
        expect(await names.isGone('system', null)).toBe(false);
    });
});

describe('chatAuthorNamesFrom', () => {
    it('reads people and Agents from the repositories given', async () => {
        const names = chatAuthorNamesFrom(
            { findById: async () => ({ displayName: 'Lena Hart', username: 'lena.hart' }) },
            { findById: async () => ({ name: 'Scout' }) },
        );

        expect(await names.nameOf('user', 'u-lena')).toBe('Lena Hart');
        expect(await names.nameOf('agent', 'a-scout')).toBe('Scout');
    });

    it('names only Agents without a people repository, and nobody without either', async () => {
        const agentsOnly = chatAuthorNamesFrom(undefined, {
            findById: async () => ({ name: 'Scout' }),
        });
        const neither = chatAuthorNamesFrom(undefined, undefined);

        expect(await agentsOnly.nameOf('user', 'u-lena')).toBeUndefined();
        expect(await agentsOnly.nameOf('agent', 'a-scout')).toBe('Scout');
        expect(await neither.nameOf('agent', 'a-scout')).toBeUndefined();
        expect(await neither.isGone('user', 'u-lena')).toBe(false);
        expect(await neither.isGone('agent', 'a-scout')).toBe(false);
    });
});
