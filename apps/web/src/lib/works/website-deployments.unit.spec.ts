import { describe, expect, it } from 'vitest';
import type { ListedDeployment } from '@/lib/api/plugins-capabilities/deploy';
import { websiteDeploymentViews } from './website-deployments';

const NOW = Date.parse('2026-12-28T08:00:00.000Z');
const LAST_NIGHT = '2026-12-28T01:00:00.000Z';
const FIVE_MINUTES_AGO = '2026-12-28T07:55:00.000Z';

const names = {
    providers: new Map([
        ['k8s', 'Kubernetes'],
        ['vercel', 'Vercel'],
    ]),
    people: new Map([['person-ines', 'ines']]),
};

function viewOf(row: Partial<ListedDeployment>) {
    const listed: ListedDeployment = {
        id: 'd1',
        environment: 'production',
        provider: 'vercel',
        state: 'READY',
        triggerSource: 'manual',
        createdAt: LAST_NIGHT,
        ...row,
    };
    const [view] = websiteDeploymentViews([listed], names, NOW);
    return view;
}

describe('websiteDeploymentViews', () => {
    it('sends only what the page shows, and no internal field of the row', () => {
        const row = {
            provider: 'k8s',
            deployTarget: 'k8s:custom-kubeconfig:0123456789abcdef',
            requestedByUserId: 'person-ines',
            website: 'https://gardens.example.com',
            workId: 'w1',
            triggeredByUserId: 'person-owner',
            tenantId: 'tenant-1',
            providerDeploymentId: 'internal-1',
            appRender: { namespace: 'internal' },
        };

        expect(viewOf(row)).toEqual({
            id: 'd1',
            createdAt: LAST_NIGHT,
            result: 'online',
            providerName: 'Kubernetes',
            place: 'ownCluster',
            startedBy: 'person',
            personName: 'ines',
            note: null,
            report: null,
            address: 'https://gardens.example.com',
        });
    });

    it.each([
        ['k8s:ever-works', 'Ever Works', null],
        ['k8s:k8s-works-shared', 'Kubernetes', 'sharedCluster'],
        ['k8s:a-place-of-tomorrow', 'Kubernetes', null],
        [null, 'Kubernetes', null],
    ])('names the place %s', (deployTarget, providerName, place) => {
        expect(viewOf({ provider: 'k8s', deployTarget })).toMatchObject({ providerName, place });
    });

    it.each([
        ['ERROR', 'Workflow dispatch failed', 'buildNotStarted', null],
        ['ERROR', 'The quota is used up', 'reported', 'The quota is used up'],
        ['ERROR', null, 'noReason', null],
        ['TIMEOUT', null, 'timedOut', null],
        ['CANCELED', null, 'canceled', null],
        ['READY', null, null, null],
    ])('explains %s with the error %s', (state, lastError, note, report) => {
        expect(viewOf({ state, lastError })).toMatchObject({ note, report });
    });

    it('takes a secret out of the reported error', () => {
        const lastError = `Bad credentials for ghp_${'a1B2'.repeat(9)}`;

        const { report } = viewOf({ state: 'ERROR', lastError });

        expect(report).toContain('Bad credentials');
        expect(report).not.toContain('ghp_');
    });

    it('offers no address for a deployment that failed or an address that is no website', () => {
        const website = 'https://gardens.example.com';
        expect(viewOf({ state: 'ERROR', website }).address).toBeNull();
        expect(viewOf({ website: 'javascript:alert(1)' }).address).toBeNull();
    });

    it('does not call a deployment running that stopped hours ago without an ending', () => {
        expect(viewOf({ state: 'BUILDING', createdAt: FIVE_MINUTES_AGO }).result).toBe(
            'inProgress',
        );
        expect(viewOf({ state: 'BUILDING', createdAt: LAST_NIGHT }).result).toBe('unknown');
    });

    it('leaves previews out: they never put the website online', () => {
        expect(viewOf({ environment: 'preview' })).toBeUndefined();
    });
});
