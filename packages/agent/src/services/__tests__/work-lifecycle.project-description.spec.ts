jest.mock('@src/generators/data-generator/data-generator.service', () => ({
    DataGeneratorService: class DataGeneratorService {},
}));
jest.mock('@src/generators/markdown-generator/markdown-generator.service', () => ({
    MarkdownGeneratorService: class MarkdownGeneratorService {},
}));
jest.mock('@src/generators/website-generator/website-generator.service', () => ({
    WebsiteGeneratorService: class WebsiteGeneratorService {},
}));
jest.mock('@src/generators/website-generator/website-update.service', () => ({
    WebsiteUpdateService: class WebsiteUpdateService {},
}));

import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UpdateWorkDto } from '@src/dto/update-work.dto';
import type { User } from '@src/entities/user.entity';
import { WorkLifecycleService } from '../work-lifecycle.service';

const user = { id: 'u-1', email: 'u@example.com' } as User;
const PLAN = `Omar moves on 31 January.\n\n- Rent the van\n- Call the painter\n\n${'x'.repeat(850)}`;

function build(kind: string) {
    const work = {
        id: 'w-1',
        name: 'Move',
        description: 'A description',
        owner: 'acme',
        organization: false,
        readmeConfig: {},
        userId: user.id,
        kind,
        getRepoOwner: () => 'acme',
    };
    const update = jest.fn(async (_id: string, data: object) => ({ ...work, ...data }));
    const ownership = { ensureCanEdit: jest.fn().mockResolvedValue({ work }) };
    const unused = {} as never;
    const service = new WorkLifecycleService(
        { update } as never,
        unused,
        unused,
        unused,
        unused,
        unused,
        ownership as never,
        unused,
        unused,
        unused,
        unused,
        unused,
        unused,
        unused,
        { emit: jest.fn(), emitAsync: jest.fn().mockResolvedValue([]) } as never,
        unused,
        unused,
    );
    const save = async (body: Record<string, unknown>) => {
        const dto = plainToInstance(UpdateWorkDto, body);
        expect(validateSync(dto)).toEqual([]);
        return service.updateWork('w-1', dto, user);
    };
    const stored = () => (update.mock.calls[0][1] as { description: string }).description;
    return { save, stored, update };
}

describe('the description an update stores', () => {
    it('keeps the whole text of a Project with its line breaks', async () => {
        const { save, stored } = build('project');

        await save({ name: 'The big move', description: `  ${PLAN}\n` });

        expect(PLAN.length).toBeGreaterThan(900);
        expect(stored()).toBe(PLAN);
    });

    it('refuses a Project text over 2,000 characters instead of cutting it', async () => {
        const { save, update } = build('project');

        const refusal = save({ description: 'x'.repeat(2001) });

        await expect(refusal).rejects.toThrow(BadRequestException);
        await expect(refusal).rejects.toThrow(/shorter than or equal to 2000 characters/);
        expect(update).not.toHaveBeenCalled();
    });

    it.each(['directory', 'repo', 'app'])('still puts a %s Work on one line', async (kind) => {
        const { save, stored } = build(kind);

        await save({ description: ` Tools\nfor   gardeners ${'x'.repeat(2500)}` });

        expect(stored()).toHaveLength(500);
        expect(stored()).toMatch(/^Tools for gardeners x/);
    });

    it('keeps what is stored when the new text is blank', async () => {
        const { save, stored } = build('project');

        await save({ description: ' \n ' });

        expect(stored()).toBe('A description');
    });
});
