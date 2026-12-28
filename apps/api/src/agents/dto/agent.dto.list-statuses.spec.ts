import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListAgentsQueryDto } from './agent.dto';

async function read(query: Record<string, unknown>) {
    const dto = plainToInstance(ListAgentsQueryDto, query);
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    return { dto, errors };
}

describe('ListAgentsQueryDto statuses', () => {
    it('reads a comma-separated list', async () => {
        const { dto, errors } = await read({ statuses: 'active, running' });

        expect(errors).toEqual([]);
        expect(dto.statuses).toEqual(['active', 'running']);
    });

    it('treats an empty value as no filter', async () => {
        const { dto, errors } = await read({ statuses: '' });

        expect(errors).toEqual([]);
        expect(dto.statuses).toBeUndefined();
    });

    it('refuses a status that does not exist', async () => {
        const { errors } = await read({ statuses: 'active,sleeping' });

        expect(errors.map((error) => error.property)).toEqual(['statuses']);
    });

    it('keeps the single status as it was', async () => {
        const { dto, errors } = await read({ status: 'error' });

        expect(errors).toEqual([]);
        expect(dto.status).toBe('error');
        expect(dto.statuses).toBeUndefined();
    });
});
