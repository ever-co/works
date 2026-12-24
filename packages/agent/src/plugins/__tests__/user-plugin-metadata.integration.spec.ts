import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { EventSourceFailure } from '@ever-works/contracts';
import type { JsonSchema } from '@ever-works/plugin';
import { DataSource, type Repository } from 'typeorm';
import { PluginEntity } from '../entities/plugin.entity';
import { UserPluginEntity } from '../entities/user-plugin.entity';
import { PluginRepository } from '../repositories/plugin.repository';
import { UserPluginRepository } from '../repositories/user-plugin.repository';
import { PluginOperationsService } from '../services/plugin-operations.service';
import { PluginSettingsService } from '../services/plugin-settings.service';
import { SettingsSchemaValidatorService } from '../services/settings-schema-validator.service';
import { createRegistry, registerColdPlugin } from './cold-plugin.fixture';

// Same isolation as plugin-operations.service.spec.ts: the facades barrel
// pulls in the whole agent graph.
jest.mock('../../facades', () => ({
    AiFacadeService: class AiFacadeService {},
}));

jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});

const USER = 'user-1';
const PLUGIN = 'tracker-connector';
const SCHEMA = {
    type: 'object',
    properties: { project: { type: 'string' } },
} as unknown as JsonSchema;

const FAILURE: EventSourceFailure = {
    reason: 'credential_rejected',
    count: 1,
    firstFailedAt: '2026-12-17T08:05:00.000Z',
    lastFailedAt: '2026-12-17T08:05:00.000Z',
    lastReadAt: '2026-12-17T08:00:00.000Z',
};

describe('the metadata of a plugin and its writers (better-sqlite3)', () => {
    let dataSource: DataSource;
    let rows: Repository<UserPluginEntity>;
    let userPlugins: UserPluginRepository;
    let service: PluginOperationsService;

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [PluginEntity, UserPluginEntity],
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        const plugins = dataSource.getRepository(PluginEntity);
        await plugins.save({
            pluginId: PLUGIN,
            name: 'Tracker Connector',
            version: '1.0.0',
            category: 'connector',
        });
        rows = dataSource.getRepository(UserPluginEntity);
        userPlugins = new UserPluginRepository(rows);
        await rows.save({
            userId: USER,
            pluginId: PLUGIN,
            pluginEntityId: 'entity-1',
            enabled: true,
            settings: { project: 'old' },
            secretSettings: {},
            metadata: { version: 1 },
        });

        const registry = createRegistry();
        registerColdPlugin(registry, { id: PLUGIN, settingsSchema: SCHEMA });
        const validator = new SettingsSchemaValidatorService();
        service = new PluginOperationsService(
            plugins,
            rows,
            {} as never,
            registry,
            validator,
            new PluginSettingsService(
                registry,
                new PluginRepository(plugins),
                userPlugins,
                {} as never,
                new EventEmitter2(),
                validator,
            ),
            {} as never,
        );
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await dataSource.destroy();
    });

    const stored = () => rows.findOneByOrFail({ userId: USER, pluginId: PLUGIN });

    const recordFailure = () =>
        userPlugins.changeMetadata(USER, PLUGIN, (metadata) => ({
            ...metadata,
            eventSourceFailure: FAILURE,
        }));

    /** A pull fails right after the request has read the row. */
    const failAPullAfterTheNextRead = () => {
        const read = rows.findOne.bind(rows);
        jest.spyOn(rows, 'findOne').mockImplementationOnce(async (options) => {
            const row = await read(options);
            await recordFailure();
            return row;
        });
    };

    it('keeps the changes of two writers at the same time', async () => {
        await Promise.all([
            recordFailure(),
            userPlugins.changeMetadata(USER, PLUGIN, (metadata) => ({ ...metadata, version: 2 })),
        ]);

        expect((await stored()).metadata).toEqual({ version: 2, eventSourceFailure: FAILURE });
    });

    it('takes one key away and leaves the others', async () => {
        await recordFailure();

        await userPlugins.changeMetadata(USER, PLUGIN, ({ eventSourceFailure, ...rest }) => rest);

        expect((await stored()).metadata).toEqual({ version: 1 });
    });

    it('writes nothing when there is nothing to change', async () => {
        const change = jest.spyOn(rows, 'createQueryBuilder');

        const metadata = await userPlugins.changeMetadata(USER, PLUGIN, (current) => current);

        expect(metadata).toEqual({ version: 1 });
        expect(change).toHaveBeenCalledTimes(1);
    });

    it('says so when others write faster than it can', async () => {
        let writes = 0;
        const change = userPlugins.changeMetadata(USER, PLUGIN, (metadata) => {
            writes += 1;
            void dataSource.query('UPDATE user_plugins SET metadata = ?', [`{"writes":${writes}}`]);
            return { ...metadata, mine: true };
        });

        await expect(change).rejects.toThrow('kept changing');
        expect((await stored()).metadata).toEqual({ writes });
    });

    it('answers null for a plugin the person does not have', async () => {
        expect(await userPlugins.changeMetadata('user-2', PLUGIN, () => ({}))).toBeNull();
    });

    it.each([
        [
            'the form is saved',
            () => service.updateUserPluginSettings(PLUGIN, USER, { project: 'new' }),
        ],
        ['the plugin is switched off', () => service.disablePluginForUser(PLUGIN, USER)],
        ['the plugin is switched on again', () => service.enablePluginForUser(PLUGIN, USER)],
    ])('keeps a failure stored while %s', async (_name, request) => {
        failAPullAfterTheNextRead();

        await request();

        expect((await stored()).metadata).toEqual({ version: 1, eventSourceFailure: FAILURE });
    });

    it('does not take an old copy of what the pull keeps back from a request', async () => {
        const response = await service.updateUserPluginSettings(
            PLUGIN,
            USER,
            { project: 'new' },
            undefined,
            { version: 3, eventSourceFailure: FAILURE, eventSourceUnreadParts: [FAILURE] },
        );

        expect(await stored()).toMatchObject({
            settings: { project: 'new' },
            metadata: { version: 3 },
        });
        expect((await stored()).metadata).not.toHaveProperty('eventSourceFailure');
        expect((await stored()).metadata).not.toHaveProperty('eventSourceUnreadParts');
        expect(response.metadata).toEqual({ version: 3 });
    });
});
