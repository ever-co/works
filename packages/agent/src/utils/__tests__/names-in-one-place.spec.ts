import { ConflictException } from '@nestjs/common';
import { AgentsService } from '../../agents/agents.service';
import { AgentScope } from '../../entities/agent.entity';
import { EnvironmentsService } from '../../environments/environments.service';
import { SkillsService } from '../../skills/skills.service';

/** The columns the checks read, with whatever else the service wrote. */
interface Row {
    id: string;
    slug: string;
    name?: string;
    title?: string;
}

/** A place that holds entries of one kind, behind the service people use. */
interface Place {
    create(name: string): Promise<unknown>;
    remove(name: string): void;
    slugs(): string[];
}

interface PlaceWithRename extends Place {
    rename(from: string, to: string): Promise<unknown>;
}

const DATES = { createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01') };

/** The table of one kind: `slug` is unique in it, as in the database. */
class Table {
    rows: Row[] = [];
    private lastId = 0;

    readonly all = async (): Promise<Row[]> => this.rows;

    readonly byId = async (id: string): Promise<Row | null> =>
        this.rows.find((row) => row.id === id) ?? null;

    readonly create = async (data: Partial<Row>): Promise<Row> => {
        this.lastId += 1;
        const row = { ...DATES, ...data, id: `id-${this.lastId}` } as Row;
        expect(this.slugs()).not.toContain(row.slug);
        this.rows.push(row);
        return row;
    };

    readonly update = async (id: string, patch: Partial<Row>): Promise<void> => {
        this.rows = this.rows.map((row) => (row.id === id ? { ...row, ...patch } : row));
        expect(new Set(this.slugs()).size).toBe(this.rows.length);
    };

    bySlug(slug: string): Row | null {
        return this.rows.find((row) => row.slug === slug) ?? null;
    }

    idOf(name: string): string {
        const row = this.rows.find((entry) => (entry.name ?? entry.title) === name);
        if (!row) {
            throw new Error(`There is no "${name}"`);
        }
        return row.id;
    }

    remove(name: string): void {
        const id = this.idOf(name);
        this.rows = this.rows.filter((row) => row.id !== id);
    }

    slugs(): string[] {
        return this.rows.map((row) => row.slug);
    }
}

function agentsPlace(): PlaceWithRename {
    const table = new Table();
    const agents = {
        findByUserIdAndSlug: async (_user: string, _scope: string, slug: string) =>
            table.bySlug(slug),
        findNamesInScope: table.all,
        findByIdAndUser: table.byId,
        findById: table.byId,
        create: table.create,
        updateById: table.update,
    };
    const memberships = { replaceForAgent: jest.fn() };
    const budgets = { upsert: jest.fn(), findByAgentId: jest.fn() };
    const service = new AgentsService(agents as never, memberships as never, budgets as never);
    return {
        create: (name) => service.create('u1', { scope: AgentScope.TENANT, name }),
        rename: (from, to) => service.update('u1', table.idOf(from), { name: to }),
        remove: (name) => table.remove(name),
        slugs: () => table.slugs(),
    };
}

function environmentsPlace(): PlaceWithRename {
    const table = new Table();
    const environments = {
        findByUserIdAndSlug: async (_user: string, slug: string) => table.bySlug(slug),
        findByUser: table.all,
        findByIdAndUser: async (id: string) => ({ ...(await table.byId(id)) }),
        create: table.create,
        save: async (row: Row) => {
            await table.update(row.id, row);
            return row;
        },
    };
    const service = new EnvironmentsService(environments as never);
    return {
        create: (name) => service.create('u1', { name }),
        rename: (from, to) => service.update('u1', table.idOf(from), { name: to }),
        remove: (name) => table.remove(name),
        slugs: () => table.slugs(),
    };
}

function skillsPlace(): Place {
    const table = new Table();
    const skills = {
        findByOwnerSlug: async (_type: string, _owner: string, slug: string) => table.bySlug(slug),
        findTitlesOfOwner: table.all,
        create: table.create,
    };
    const service = new SkillsService(
        skills as never,
        {} as never,
        { log: async () => undefined } as never,
    );
    return {
        create: (title) =>
            service.create('u1', {
                ownerType: 'tenant',
                ownerId: 'u1',
                title,
                description: 'd',
                instructionsMd: 'x',
            }),
        remove: (title) => table.remove(title),
        slugs: () => table.slugs(),
    };
}

const DIFFERENT_NAMES = [
    ['Отчёт 2026', 'План 2026'],
    ['AI', 'AIアシスタント'],
    ['AIアシスタント', 'AI翻訳'],
    ['Report', 'Report作成'],
    ['新しい AI', '古い AI'],
    ['C++ Reviewer', 'C# Reviewer'],
];

const SAME_NAMES = [
    ['Отчёт 2026', 'Отчёт 2026'],
    ['Отчёт 2026', 'отчёт 2026'],
    ['Отчёт 2026', 'Отчёт  2026'],
    ['Отчёт 2026', ' Отчёт 2026 '],
    ['Отчёт 2026', 'Отчёт 2026!'],
    ['Отчёт 2026', 'Отчёт-2026'],
    ['Отчёт 2026', 'Отчет 2026'],
    ['Отчёт 2026', 'Отчёт 2026'.normalize('NFD')],
    ['新しい AI', '新しい ai'],
    ['新しい AI', '新しい　ＡＩ'],
    ['メモ', 'メモ!'],
    ['Łódź Guide', 'łódź guide'],
    ['Report 2026', 'report  2026!'],
    ['Café Guide', 'Cafe Guide'],
];

/** Names that were two entries before, because their slugs differ. */
const ALWAYS_TWO = [
    ['Data Bot', 'DataBot'],
    ['新しい AI', '新しいAI'],
    ['Atlas', 'Atlas™'],
];

describe.each<[string, () => Place]>([
    ['Agents', agentsPlace],
    ['Environments', environmentsPlace],
    ['Skills', skillsPlace],
])('names of %s in one place', (_kind, makePlace) => {
    const bothOrders = [...DIFFERENT_NAMES, ...ALWAYS_TWO].flatMap(([one, other]) => [
        [one, other],
        [other, one],
    ]);

    it.each(bothOrders)('takes "%s" and then "%s"', async (first, second) => {
        const place = makePlace();

        await place.create(first);
        await place.create(second);

        expect(new Set(place.slugs()).size).toBe(2);
    });

    it.each(SAME_NAMES)('has "%s" already and refuses "%s"', async (first, second) => {
        const place = makePlace();
        await place.create(first);

        await expect(place.create(second)).rejects.toThrow(ConflictException);
    });

    it('refuses a name that is there when the slug it gives is free again', async () => {
        const place = makePlace();
        await place.create('Отчёт 2026');
        await place.create('План 2026');
        place.remove('Отчёт 2026');

        await expect(place.create('План 2026')).rejects.toThrow(ConflictException);
        await expect(place.create('план 2026')).rejects.toThrow(ConflictException);
    });
});

describe.each<[string, () => PlaceWithRename]>([
    ['Agents', agentsPlace],
    ['Environments', environmentsPlace],
])('a new name for one of the %s', (_kind, makePlace) => {
    it('is refused when another one has it', async () => {
        const place = makePlace();
        await place.create('Отчёт 2026');
        await place.create('План 2026');

        await expect(place.rename('Отчёт 2026', 'План 2026')).rejects.toThrow(ConflictException);
        await expect(place.rename('План 2026', 'отчёт 2026')).rejects.toThrow(ConflictException);
    });

    it('is taken when it only gives the slug of another one', async () => {
        const place = makePlace();
        await place.create('AI');
        await place.create('Helper');

        await place.rename('Helper', 'AIアシスタント');

        expect(place.slugs()).toEqual(['ai', expect.stringMatching(/-[0-9a-f]{10}$/)]);
    });

    it('leaves the slug alone when only capitals or signs change', async () => {
        const place = makePlace();
        await place.create('Отчёт 2026');
        await place.create('План 2026');
        const slugs = place.slugs();

        await place.rename('План 2026', 'план 2026!');

        expect(place.slugs()).toEqual(slugs);
    });
});
