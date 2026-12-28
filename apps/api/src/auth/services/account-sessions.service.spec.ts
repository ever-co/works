import { createHash } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ENTITIES } from '@ever-works/agent/database';
import { AuthSession } from '@ever-works/agent/entities';
import { AccountSessionsService } from './account-sessions.service';
import { EverIdReplayService } from './ever-id-replay.service';
import { EverIdSessionService } from './ever-id-session.service';

const FIREFOX_ON_WINDOWS =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0';
const SAFARI_ON_IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';

const HOUR_MS = 60 * 60 * 1000;

function hash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
}

function signedInWith(token: string): Headers {
    return new Headers({ authorization: `Bearer ${token}` });
}

describe('AccountSessionsService', () => {
    let dataSource: DataSource;
    let sessions: AccountSessionsService;

    async function addSession(
        id: string,
        userId: string,
        values: Partial<AuthSession> = {},
    ): Promise<void> {
        await dataSource.getRepository(AuthSession).insert({
            id,
            userId,
            token: null,
            tokenHash: hash(`token-of-${id}`),
            expiresAt: new Date(Date.now() + HOUR_MS),
            ...values,
        });
    }

    async function openSessionIds(): Promise<string[]> {
        const rows = await dataSource.getRepository(AuthSession).find();
        return rows.map((row) => row.id).sort();
    }

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        const lookup = new EverIdSessionService(dataSource, new EverIdReplayService(dataSource));
        sessions = new AccountSessionsService(dataSource, lookup);
    });
    afterAll(async () => dataSource.destroy());
    beforeEach(async () => {
        await dataSource.getRepository(AuthSession).clear();
    });

    it('lists the open sessions of the person, this one first, and nobody else’s', async () => {
        await addSession('laptop', 'tom', {
            userAgent: FIREFOX_ON_WINDOWS,
            updatedAt: new Date(Date.now() - 2 * HOUR_MS),
        });
        await addSession('phone', 'tom', { userAgent: SAFARI_ON_IPHONE });
        await addSession('last-year', 'tom', { expiresAt: new Date(Date.now() - HOUR_MS) });
        await addSession('of-marie', 'marie');

        const list = await sessions.list('tom', signedInWith('token-of-laptop'));

        expect(list.total).toBe(2);
        expect(list.items).toEqual([
            expect.objectContaining({
                id: 'laptop',
                browser: 'Firefox',
                system: 'Windows',
                current: true,
            }),
            expect.objectContaining({
                id: 'phone',
                browser: 'Safari',
                system: 'iPhone',
                current: false,
            }),
        ]);
    });

    it('never gives out a token, its hash or an address', async () => {
        await addSession('laptop', 'tom', { ipAddress: '203.0.113.7' });
        // As the sign-in library writes it, before the session is used for the first time.
        await addSession('unused', 'tom', { token: 'plain-token', tokenHash: null });

        const answer = JSON.stringify(await sessions.list('tom', new Headers()));

        expect(answer).not.toContain(hash('token-of-laptop'));
        expect(answer).not.toContain('plain-token');
        expect(answer).not.toContain('203.0.113.7');
    });

    it('signs out one session of the person', async () => {
        await addSession('laptop', 'tom');
        await addSession('phone', 'tom');

        await sessions.end('tom', 'phone');

        expect(await openSessionIds()).toEqual(['laptop']);
    });

    it('does not sign out the session of somebody else', async () => {
        await addSession('of-marie', 'marie');

        await expect(sessions.end('tom', 'of-marie')).rejects.toThrow(NotFoundException);

        expect(await openSessionIds()).toEqual(['of-marie']);
    });

    it('signs out all other sessions of the person and keeps this one', async () => {
        await addSession('laptop', 'tom');
        await addSession('phone', 'tom');
        await addSession('tablet', 'tom');
        await addSession('of-marie', 'marie');

        const ended = await sessions.endOthers('tom', signedInWith('token-of-laptop'));

        expect(ended).toBe(2);
        expect(await openSessionIds()).toEqual(['laptop', 'of-marie']);
    });

    it('counts only sessions that were still open', async () => {
        await addSession('laptop', 'tom');
        await addSession('phone', 'tom');
        await addSession('last-year', 'tom', { expiresAt: new Date(Date.now() - HOUR_MS) });

        await expect(sessions.end('tom', 'last-year')).rejects.toThrow(NotFoundException);
        await expect(sessions.endOthers('tom', signedInWith('token-of-laptop'))).resolves.toBe(1);
    });

    it('signs out nothing when it does not know which session is this one', async () => {
        await addSession('laptop', 'tom');

        await expect(sessions.endOthers('tom', new Headers())).rejects.toThrow(ConflictException);

        expect(await openSessionIds()).toEqual(['laptop']);
    });
});
