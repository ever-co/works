import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { PluginInstallRequestBodyDto } from './plugin-install.dto';

const errorsFor = (version: string) =>
    validate(plainToInstance(PluginInstallRequestBodyDto, { version }));

describe('PluginInstallRequestBodyDto', () => {
    it('accepts a version range of 580 characters', async () => {
        const range = `${'^1.0.0 || '.repeat(57)}^2.10.1000`;

        expect(range).toHaveLength(580);
        expect(await errorsFor(range)).toEqual([]);
    });

    it('accepts a version text of 1,024 characters', async () => {
        expect(await errorsFor('1'.repeat(1024))).toEqual([]);
    });

    it('refuses a longer version text', async () => {
        const [error] = await errorsFor('1'.repeat(1025));

        expect(error.property).toBe('version');
        expect(error.constraints).toHaveProperty('maxLength');
    });
});
