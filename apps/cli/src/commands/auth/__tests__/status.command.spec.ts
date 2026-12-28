import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ORGANIZATION_VARIABLE } from '../../../services/organization-scope';

const getProfile = vi.hoisted(() => vi.fn());
vi.mock('../../../services/api.service', () => ({ getApiService: () => ({ getProfile }) }));

import { CredentialsService } from '../credentials.service';
import { statusCommand } from '../status.command';

describe('works auth status', () => {
    let output: string[];

    beforeEach(() => {
        output = [];
        vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
            output.push(args.map(String).join(' '));
        });
        vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        vi.spyOn(CredentialsService, 'get').mockResolvedValue({
            token: 'token',
            apiUrl: 'https://api.example.test',
            email: 'alice@example.com',
            organization: 'acme',
        });
        getProfile.mockResolvedValue({ email: 'alice@example.com' });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('names the organization and where the choice comes from', async () => {
        vi.stubEnv(ORGANIZATION_VARIABLE, '');

        await statusCommand.parseAsync([], { from: 'user' });

        expect(output.join('\n')).toContain('Organization: acme (chosen with "works org use")');
    });

    it('still checks the token when the variable cannot be read', async () => {
        vi.stubEnv(ORGANIZATION_VARIABLE, 'Not A Name');

        await statusCommand.parseAsync([], { from: 'user' });

        const text = output.join('\n');
        expect(text).toContain(`Organization: not readable. ${ORGANIZATION_VARIABLE} takes`);
        expect(text).toContain('Token is valid');
        expect(process.exit).not.toHaveBeenCalled();
    });
});
