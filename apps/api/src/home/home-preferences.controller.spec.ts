import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

// The convention of `home.controller.spec.ts`: the entity runtime stays out of a controller test.
jest.mock('@ever-works/agent/home', () => ({ HomePreferencesService: class {} }));

import type { HomePreferencesService } from '@ever-works/agent/home';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { UpdateHomePreferencesDto } from './dto/home-preferences.dto';
import { HomePreferencesController } from './home-preferences.controller';

const auth = { userId: 'user-1' } as AuthenticatedUser;

function createController() {
    const preferences = {
        get: jest.fn().mockResolvedValue({ hiddenBlocks: ['today'] }),
        setHiddenBlocks: jest.fn().mockResolvedValue({ hiddenBlocks: [] }),
    };
    const controller = new HomePreferencesController(
        preferences as unknown as HomePreferencesService,
    );
    return { controller, preferences };
}

async function problemsOf(body: unknown): Promise<number> {
    const errors = await validate(plainToInstance(UpdateHomePreferencesDto, body));
    return errors.length;
}

describe('HomePreferencesController', () => {
    it('answers only a signed-in person', () => {
        expect(Reflect.getMetadata(IS_PUBLIC_KEY, HomePreferencesController)).toBeUndefined();
    });

    it('reads and saves for the person of the session', async () => {
        const { controller, preferences } = createController();

        await expect(controller.get(auth)).resolves.toEqual({ hiddenBlocks: ['today'] });
        expect(preferences.get).toHaveBeenCalledWith('user-1');

        await controller.update(auth, { hiddenBlocks: [] });
        expect(preferences.setHiddenBlocks).toHaveBeenCalledWith('user-1', []);
    });

    it('takes an unknown name, and refuses what is not a list of names', async () => {
        await expect(problemsOf({ hiddenBlocks: ['today', 'tomorrow'] })).resolves.toBe(0);
        await expect(problemsOf({})).resolves.toBe(1);
        await expect(problemsOf({ hiddenBlocks: 'today' })).resolves.toBe(1);
        await expect(problemsOf({ hiddenBlocks: [7] })).resolves.toBe(1);
        await expect(problemsOf({ hiddenBlocks: Array(51).fill('today') })).resolves.toBe(1);
    });
});
