import { createPrivateKey, createPublicKey, sign, verify, type webcrypto } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { AppSpec } from '@ever-works/contracts';
import { ENTITIES } from '../../database/_entities-inventory';
import { WorkAppEnvValueRepository } from '../../database/repositories/work-app-env-value.repository';
import { WorkAppEnvValue } from '../../entities/work-app-env-value.entity';
import { PluginSecretEncService } from '../../plugins/services/plugin-secret-enc.service';
import { AppEnvCrypto } from '../app-env-crypto';
import { AppEnvService } from '../app-env.service';
import {
    AppEnvGeneratorError,
    generateAppEnvValue,
    generateKeypair,
    type AppEnvKeypair,
} from '../generators';

/**
 * APW-07 T42 — the `base64url-raw` keypair format (R-11, S30, ACC-07-29): the bare
 * private and public key in base64url, the shape web push libraries read.
 */

const WORK_ID = '11111111-1111-4111-8111-111111111111';
const DATA = Buffer.from('ever-works raw keypair signature check');
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** The public JWK of a raw pair, rebuilt from nothing but its public half. */
function publicJwk(type: 'ed25519' | 'ec-p256', publicValue: string): webcrypto.JsonWebKey {
    if (type === 'ed25519') {
        return { kty: 'OKP', crv: 'Ed25519', x: publicValue };
    }
    const point = Buffer.from(publicValue, 'base64url');
    return {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url'),
    };
}

function signatureVerifies(type: 'ed25519' | 'ec-p256', pair: AppEnvKeypair): boolean {
    const algorithm = type === 'ed25519' ? null : 'sha256';
    const key = publicJwk(type, pair.publicValue);
    const privateKey = createPrivateKey({ key: { ...key, d: pair.value }, format: 'jwk' });
    const publicKey = createPublicKey({ key, format: 'jwk' });
    const signature = sign(algorithm, DATA, privateKey);
    return verify(algorithm, DATA, publicKey, signature);
}

describe('keypair format base64url-raw', () => {
    it.each([
        ['ed25519', 43, 43],
        ['ec-p256', 43, 87],
    ] as const)(
        'makes a raw %s pair of %i and %i characters whose halves belong together',
        (type, privateLength, publicLength) => {
            const pair = generateKeypair(type, 'base64url-raw');

            expect(pair.value).toHaveLength(privateLength);
            expect(pair.value).toMatch(BASE64URL);
            expect(pair.publicValue).toHaveLength(publicLength);
            expect(pair.publicValue).toMatch(BASE64URL);
            expect(signatureVerifies(type, pair)).toBe(true);
        },
    );

    it('starts a P-256 public key with the marker of an uncompressed point', () => {
        const pair = generateKeypair('ec-p256', 'base64url-raw');

        expect(Buffer.from(pair.publicValue, 'base64url')[0]).toBe(4);
    });

    it.each(['rsa-2048', 'rsa-4096'] as const)('refuses %s, which has no raw form', (type) => {
        expect(() => generateKeypair(type, 'base64url-raw')).toThrow(AppEnvGeneratorError);
    });

    it('records the type and the format as the fingerprint of the generator', () => {
        const generated = generateAppEnvValue({
            kind: 'keypair',
            keypair: { type: 'ec-p256', format: 'base64url-raw' },
        });

        expect(generated.fingerprint).toBe('keypair:ec-p256:base64url-raw');
    });

    describe('stored for an App Work', () => {
        const savedKey = process.env.PLUGIN_SECRET_ENCRYPTION_KEY;
        let dataSource: DataSource;

        beforeAll(async () => {
            process.env.PLUGIN_SECRET_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('hex');
            dataSource = new DataSource({
                type: 'better-sqlite3',
                database: ':memory:',
                entities: ENTITIES,
                synchronize: true,
                logging: false,
            });
            await dataSource.initialize();
            await dataSource.query('PRAGMA foreign_keys = OFF');
        });

        afterAll(async () => {
            await dataSource.destroy();
            if (savedKey === undefined) {
                delete process.env.PLUGIN_SECRET_ENCRYPTION_KEY;
            } else {
                process.env.PLUGIN_SECRET_ENCRYPTION_KEY = savedKey;
            }
        });

        it('makes the pair once and never again, with the public half beside it', async () => {
            const rows = dataSource.getRepository(WorkAppEnvValue);
            const crypto = new AppEnvCrypto(new PluginSecretEncService());
            const spec = {
                kind: 'app',
                env: [
                    {
                        name: 'VAPID_PRIVATE_KEY',
                        required: true,
                        generate: {
                            kind: 'keypair',
                            keypair: { type: 'ec-p256', format: 'base64url-raw' },
                        },
                    },
                ],
            } as unknown as AppSpec;
            const service = new AppEnvService(new WorkAppEnvValueRepository(rows), rows, crypto, {
                read: async () => ({ spec, specHash: 'hash-1', commitSha: 'commit-1' }),
            });

            const first = await service.ensureGenerated(WORK_ID);
            const before = await rows.find({ order: { name: 'ASC' } });
            const second = await service.ensureGenerated(WORK_ID);
            const after = await rows.find({ order: { name: 'ASC' } });

            expect(first.created.map((created) => created.name)).toEqual(['VAPID_PRIVATE_KEY']);
            expect(first.skipped).toEqual([]);
            expect(before.map((row) => row.name)).toEqual([
                'VAPID_PRIVATE_KEY',
                'VAPID_PRIVATE_KEY_PUBLIC',
            ]);
            const pair = {
                value: crypto.decrypt(before[0].valueEncrypted),
                publicValue: crypto.decrypt(before[1].valueEncrypted),
            };
            expect(signatureVerifies('ec-p256', pair)).toBe(true);

            expect(second.created).toEqual([]);
            expect(after.map((row) => row.valueEncrypted)).toEqual(
                before.map((row) => row.valueEncrypted),
            );
        });
    });
});
