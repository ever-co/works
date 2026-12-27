import { BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Repository } from 'typeorm';
import type { JsonSchema } from '@ever-works/plugin';
import { PluginOperationsService } from '../services/plugin-operations.service';
import type { PluginSecretEncService } from '../services/plugin-secret-enc.service';
import { PluginSettingsService } from '../services/plugin-settings.service';
import { SettingsSchemaValidatorService } from '../services/settings-schema-validator.service';
import type { PluginEntity } from '../entities/plugin.entity';
import type { UserPluginEntity } from '../entities/user-plugin.entity';
import type { WorkPluginEntity } from '../entities/work-plugin.entity';
import type { PluginRepository } from '../repositories/plugin.repository';
import type { UserPluginRepository } from '../repositories/user-plugin.repository';
import type { WorkPluginRepository } from '../repositories/work-plugin.repository';
import type { WorkOwnershipService } from '../../services/work-ownership.service';
import { createRegistry, registerColdPlugin } from './cold-plugin.fixture';

type Settings = Record<string, unknown>;

export interface PluginRow {
    settings: Settings;
    secretSettings: Settings;
    [column: string]: unknown;
}

/** One row that both services read and write, as in the database. */
export class PluginRowTable {
    constructor(public saved: PluginRow | null) {}

    readonly find = jest.fn(async () => []);
    readonly findOne = jest.fn(async () => this.saved && { ...this.saved });
    readonly create = jest.fn((created: PluginRow) => created);
    readonly save = jest.fn(async (changed: PluginRow) => {
        this.saved = { ...changed };
        return changed;
    });

    /** Keeps the two last arguments of `updateSettings`: the settings and the secrets. */
    readonly updateSettings = jest.fn(async (...args: unknown[]) => {
        const [settings, secretSettings] = args.slice(-2) as [Settings, Settings];
        this.saved = { ...(this.saved as PluginRow), settings, secretSettings };
    });

    /** Takes the changed columns as its last argument. */
    readonly update = jest.fn(async (...args: unknown[]) => {
        this.saved = { ...(this.saved as PluginRow), ...(args.at(-1) as Partial<PluginRow>) };
    });
}

export interface SavedSettings {
    settings: Settings;
    secretSettings?: Settings;
}

function rowOf(pluginId: string, saved: SavedSettings): PluginRow {
    return {
        userId: 'user-1',
        workId: 'work-1',
        pluginId,
        pluginEntityId: 'entity-1',
        enabled: true,
        secretSettings: {},
        metadata: {},
        ...saved,
    };
}

interface PluginRows {
    pluginId: string;
    settingsSchema: JsonSchema;
    user: SavedSettings;
    /** Null while the Work has nothing of its own. */
    work: SavedSettings | null;
    installation?: Settings;
    secretEnc?: PluginSecretEncService;
}

/** The two services over the real schema check, on the rows of an account and a Work. */
export function servicesOnRows(rows: PluginRows) {
    const { pluginId, settingsSchema, user, work, installation = {}, secretEnc } = rows;
    const registry = createRegistry();
    registerColdPlugin(registry, { id: pluginId, settingsSchema });
    const users = new PluginRowTable(rowOf(pluginId, user));
    const works = new PluginRowTable(work && rowOf(pluginId, work));
    const entity = { id: 'entity-1', pluginId, settings: installation, secretSettings: {} };
    const plugins = {
        findOne: jest.fn().mockResolvedValue(entity),
        findByPluginId: jest.fn().mockResolvedValue(entity),
        updateSettings: jest.fn(),
    };
    const validator = new SettingsSchemaValidatorService();
    const settingsService = new PluginSettingsService(
        registry,
        plugins as unknown as PluginRepository,
        {
            findByUserAndPlugin: users.findOne,
            updateSettings: users.updateSettings,
        } as unknown as UserPluginRepository,
        {
            findByWorkAndPlugin: works.findOne,
            updateSettings: works.updateSettings,
            updateByWorkAndPlugin: works.update,
        } as unknown as WorkPluginRepository,
        new EventEmitter2(),
        validator,
        secretEnc,
    );
    const service = new PluginOperationsService(
        plugins as unknown as Repository<PluginEntity>,
        users as unknown as Repository<UserPluginEntity>,
        works as unknown as Repository<WorkPluginEntity>,
        registry,
        validator,
        settingsService,
        {} as never,
        new EventEmitter2(),
        undefined,
        {
            ensureCanEdit: jest.fn().mockResolvedValue(undefined),
            ensureCanView: jest.fn().mockResolvedValue(undefined),
        } as unknown as WorkOwnershipService,
    );
    return { service, settingsService, plugins, users, works };
}

/** The reasons of the `Invalid plugin settings` 400. */
export async function reasonsOf(save: Promise<unknown>): Promise<string> {
    const refusal: unknown = await save.then(
        () => null,
        (caught: unknown) => caught,
    );
    expect(refusal).toBeInstanceOf(BadRequestException);
    const body = (refusal as BadRequestException).getResponse();
    expect(body).toMatchObject({ message: 'Invalid plugin settings' });
    return (body as { errors: string[] }).errors.join(' ');
}
