import { config as agentConfig } from '@ever-works/agent/config';
import { BUNDLED_TENANT_JOB_RUNTIME_PROVIDERS } from './constants';
import { unrecognisedJobRuntimeWarning } from './job-runtime-boot-log';

describe('unrecognisedJobRuntimeWarning', () => {
    const original = process.env.EVER_WORKS_JOB_RUNTIME;

    afterEach(() => {
        if (original === undefined) {
            delete process.env.EVER_WORKS_JOB_RUNTIME;
            return;
        }
        process.env.EVER_WORKS_JOB_RUNTIME = original;
    });

    it('names the requested value and the runtime the API falls back to', () => {
        const warning = unrecognisedJobRuntimeWarning('nod', 'trigger');

        expect(warning).toContain("EVER_WORKS_JOB_RUNTIME='nod'");
        expect(warning).toContain("falling back to the default ('trigger')");
    });

    it.each([...BUNDLED_TENANT_JOB_RUNTIME_PROVIDERS])(
        'offers %s, which the API accepts',
        (providerId) => {
            process.env.EVER_WORKS_JOB_RUNTIME = providerId;

            expect(agentConfig.jobRuntime.getActiveProviderId()).toBe(providerId);
            expect(unrecognisedJobRuntimeWarning('nod', 'trigger')).toContain(providerId);
        },
    );

    it('lists the fleet runtime among the valid ids', () => {
        expect(unrecognisedJobRuntimeWarning('nod', 'trigger')).toContain(
            'Valid ids: trigger | temporal | bullmq | pgboss | inngest | node.',
        );
    });
});
