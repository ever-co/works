jest.mock('@ever-works/agent/plugins', () => ({ PluginAllowlistRepository: class {} }));
jest.mock('../auth', () => ({ AuthSessionGuard: class {} }));
jest.mock('../auth/guards/platform-admin.guard', () => ({ IsPlatformAdminGuard: class {} }));

import { ConflictException } from '@nestjs/common';
import type { PluginAllowlistRepository } from '@ever-works/agent/plugins';
import { QueryFailedError } from 'typeorm';
import { PluginAllowlistController } from './allowlist.controller';

const BODY = { packageName: '@some-vendor/cool-plugin', versionRange: '^2.0.0' };

function refusedInsert(code: string, message: string): QueryFailedError {
    const driverError = Object.assign(new Error(message), { code });
    return new QueryFailedError('INSERT INTO "plugin_allowlist"', [], driverError);
}

describe('PluginAllowlistController', () => {
    const create = jest.fn();
    const controller = new PluginAllowlistController({
        create,
    } as unknown as PluginAllowlistRepository);

    beforeEach(() => create.mockReset());

    it('adds a package, switched on and from npm unless the request says otherwise', async () => {
        const createdAt = new Date('2026-12-01T09:00:00.000Z');
        create.mockImplementation(async (row) => ({ id: 'entry-1', createdAt, ...row }));

        const entry = await controller.create(BODY);

        expect(create).toHaveBeenCalledWith({
            ...BODY,
            integrity: null,
            source: 'npm',
            enabled: true,
        });
        expect(entry).toMatchObject({ id: 'entry-1', ...BODY, enabled: true });
    });

    it.each([
        ['23505', 'duplicate key value violates unique constraint'],
        ['SQLITE_CONSTRAINT_UNIQUE', 'UNIQUE constraint failed: plugin_allowlist.packageName'],
        ['ER_DUP_ENTRY', 'Duplicate entry'],
    ])('says that the package is already listed (%s)', async (code, message) => {
        create.mockRejectedValue(refusedInsert(code, message));

        const adding = controller.create(BODY);

        await expect(adding).rejects.toBeInstanceOf(ConflictException);
        await expect(adding).rejects.toThrow(
            '"@some-vendor/cool-plugin" is already on the allowlist.',
        );
    });

    it('leaves every other failure as it is', async () => {
        const failure = refusedInsert('SQLITE_FULL', 'database or disk is full');
        create.mockRejectedValue(failure);

        await expect(controller.create(BODY)).rejects.toBe(failure);
    });
});
