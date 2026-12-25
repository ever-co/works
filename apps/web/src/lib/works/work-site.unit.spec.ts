import { describe, expect, it } from 'vitest';
import type { Work } from '@/lib/api/types-only';
import { workSiteAddress } from './work-site';

const SITE = 'https://herbs.example.com';
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function aWork({ live = false, readiness = 'pending', startedAt = minutesAgo(3) } = {}): Work {
    return {
        website: SITE,
        appLauncher: { exposed: null, effectiveExposed: false, live },
        currentHealth: { state: 'idle', deployment: { readiness } },
        lastRun: { generation: null, deployment: { status: 'BUILDING', startedAt } },
    } as unknown as Work;
}

describe('the address of the published site', () => {
    it('is not offered while the first site is being built', () => {
        expect(workSiteAddress(aWork())).toBeNull();
    });

    it.each([
        ['once the site is ready', aWork({ live: true, readiness: 'ready' })],
        ['while a later version is being built', aWork({ live: true })],
        ['when the build stopped without telling anyone', aWork({ startedAt: minutesAgo(61) })],
        ['when nothing says that it is being built', aWork({ readiness: 'unknown' })],
        ['for an answer that does not tell', { website: SITE } as Work],
    ])('is offered %s', (_when, work) => {
        expect(workSiteAddress(work)).toBe(SITE);
    });

    it('is empty for a Work without a site', () => {
        expect(workSiteAddress({ website: undefined } as Work)).toBeNull();
    });
});
