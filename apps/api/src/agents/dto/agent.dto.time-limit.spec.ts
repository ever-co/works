import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateAgentDto } from './agent.dto';

/** `PATCH /api/agents/:id` with the time limit of the Agent. */
describe('UpdateAgentDto: maxRunDurationSeconds', () => {
    async function errorsOf(maxRunDurationSeconds: unknown): Promise<string[]> {
        const dto = plainToInstance(UpdateAgentDto, { maxRunDurationSeconds });
        const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
        return errors.map((error) => error.property);
    }

    it.each([60, 3600, 14_400, null, undefined])('accepts %p', async (value) => {
        await expect(errorsOf(value)).resolves.toEqual([]);
    });

    it.each([59, 14_401, 0, -1, 90.5, '3600', 'forever'])('refuses %p', async (value) => {
        await expect(errorsOf(value)).resolves.toEqual(['maxRunDurationSeconds']);
    });
});
