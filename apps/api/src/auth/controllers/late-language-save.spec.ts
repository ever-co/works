jest.mock('@ever-works/agent/database', () => ({}));
jest.mock('@ever-works/agent/entities', () => ({
    User: class User {},
    AuthAccount: class AuthAccount {},
}));
jest.mock('@ever-works/agent/activity-log', () => ({
    ActivityLogService: class ActivityLogService {},
}));
jest.mock('@ever-works/agent/services', () => ({
    OnboardingFunnelService: class OnboardingFunnelService {},
}));

import 'reflect-metadata';
import { once } from 'node:events';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AuthAccountRepository, UserRepository } from '@ever-works/agent/database';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { UpdateProfileDto } from '../dto/update-profile.dto';
import { AuthService } from '../services/auth.service';
import { AuthController } from './auth.controller';

/**
 * Over a real connection, because the rule rests on what the server knows about it: the web
 * closes the connection when it has waited long enough for a language to be saved.
 */
describe('PUT /api/auth/profile, saves of the language that take long', () => {
    let stored: { id: string; username: string; locale: string };
    let readsToHold: Promise<void>[];
    let closedConnections: Promise<unknown>[];
    let handledSaves: Promise<unknown>[];
    let updates: jest.Mock;
    let server: http.Server;
    let url: string;

    function save(body: UpdateProfileDto, signal?: AbortSignal): Promise<number | string> {
        return fetch(url, { method: 'PUT', body: JSON.stringify(body), signal }).then(
            (response) => response.status,
            (error: Error) => error.name,
        );
    }

    function heldRead() {
        let release: () => void = () => undefined;
        readsToHold.push(new Promise((resolve) => (release = resolve)));
        return { release: () => release() };
    }

    beforeEach(async () => {
        stored = { id: 'u1', username: 'marie', locale: 'en' };
        readsToHold = [];
        closedConnections = [];
        handledSaves = [];
        updates = jest.fn(async (_id: string, changes: object) => Object.assign(stored, changes));
        const users = {
            findById: async () => {
                await readsToHold.shift();
                return { ...stored };
            },
            update: updates,
        };
        const accounts = {
            findProviderAccountsByUserId: async () => [],
            findProviderAccount: async () => null,
        };
        const authService = new AuthService(
            users as unknown as UserRepository,
            accounts as unknown as AuthAccountRepository,
            { emit: jest.fn() } as unknown as EventEmitter2,
        );
        const controller = Object.create(AuthController.prototype) as AuthController;
        Object.assign(controller, { authService });

        server = http.createServer(async (request, response) => {
            let body = '';
            for await (const chunk of request) {
                body += chunk;
            }
            const signedIn = Object.assign(request, { user: { userId: 'u1' } });
            const saving = controller.updateProfile(signedIn, JSON.parse(body));
            handledSaves.push(saving);
            await saving;
            response.end();
        });
        server.on('connection', (socket) => closedConnections.push(once(socket, 'close')));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    });

    afterEach(async () => {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    });

    it('keeps the newer language when the older save comes through after the web gave it up', async () => {
        const german = heldRead();
        await expect(save({ locale: 'de' }, AbortSignal.timeout(150))).resolves.toBe(
            'TimeoutError',
        );
        await expect(save({ locale: 'fr' })).resolves.toBe(200);
        await closedConnections[0];

        german.release();
        await Promise.all(handledSaves);

        expect(updates).toHaveBeenCalledTimes(2);
        expect(stored.locale).toBe('fr');
    });

    it('stores a language that takes long as long as somebody waits for it', async () => {
        const german = heldRead();
        const answer = save({ locale: 'de' });
        setTimeout(german.release, 150);

        await expect(answer).resolves.toBe(200);
        expect(stored.locale).toBe('de');
    });

    it('stores the other fields of a request that was given up, as before', async () => {
        const profile = heldRead();
        await save({ username: 'marie-k', locale: 'de' }, AbortSignal.timeout(150));
        await closedConnections[0];

        profile.release();
        await Promise.all(handledSaves);

        expect(stored).toEqual({ id: 'u1', username: 'marie-k', locale: 'en' });
    });
});
