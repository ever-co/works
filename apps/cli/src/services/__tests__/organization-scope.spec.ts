import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    chooseOrganization,
    isOrganizationRefusal,
    isPersonalRequest,
    keepOrganization,
    ORGANIZATION_VARIABLE,
    parseOrganization,
    requestOrganization,
} from '../organization-scope';

describe('the organization a command works in', () => {
    beforeEach(() => {
        vi.stubEnv(ORGANIZATION_VARIABLE, '');
    });

    afterEach(() => {
        requestOrganization(undefined);
        vi.unstubAllEnvs();
    });

    it('is the personal workspace when nothing is chosen', () => {
        expect(chooseOrganization(undefined)).toEqual({ slug: null, source: null });
    });

    it('is the saved one until the variable or --org names another', () => {
        expect(chooseOrganization('saved-co')).toEqual({ slug: 'saved-co', source: 'saved' });

        vi.stubEnv(ORGANIZATION_VARIABLE, 'variable-co');
        expect(chooseOrganization('saved-co')).toEqual({ slug: 'variable-co', source: 'variable' });

        requestOrganization('acme');
        expect(chooseOrganization('saved-co')).toEqual({ slug: 'acme', source: 'option' });
    });

    it('goes back to the personal workspace for one command with --org personal', () => {
        requestOrganization('personal');
        expect(chooseOrganization('saved-co')).toEqual({ slug: null, source: 'option' });
    });

    it('reads the variable the way the MCP server does', () => {
        vi.stubEnv(ORGANIZATION_VARIABLE, '@personal');
        expect(chooseOrganization('saved-co').slug).toBeNull();
    });

    it('refuses text that is no short name', () => {
        expect(() => parseOrganization('Acme Ltd', '--org')).toThrow('--org takes the short name');
        expect(parseOrganization(' ACME ', '--org')).toBe('acme');
    });
});

describe('isPersonalRequest', () => {
    it('covers sign-in and the list of organizations, nothing else', () => {
        expect(isPersonalRequest('/auth/profile/fresh')).toBe(true);
        expect(isPersonalRequest('/organizations')).toBe(true);
        expect(isPersonalRequest('/organizations/o-1/members')).toBe(false);
        expect(isPersonalRequest('/works?limit=20')).toBe(false);
    });
});

describe('isOrganizationRefusal', () => {
    it('tells a refused organization from a Work that is missing', () => {
        const refused = { status: 404, data: { message: "Slug 'acme' not found" } };
        const foreign = {
            status: 403,
            data: { message: 'Scope does not belong to authenticated user' },
        };
        const missingWork = { status: 404, data: { message: 'Work not found' } };

        expect(isOrganizationRefusal(refused)).toBe(true);
        expect(isOrganizationRefusal(foreign)).toBe(true);
        expect(isOrganizationRefusal(missingWork)).toBe(false);
        expect(isOrganizationRefusal(undefined)).toBe(false);
    });
});

describe('keepOrganization', () => {
    const omar = {
        email: 'omar@example.com',
        apiUrl: 'https://api.example.com',
        organization: 'acme',
    };

    it('keeps the choice when the same person signs in again', () => {
        const next = { email: 'omar@example.com', apiUrl: 'https://api.example.com' };
        expect(keepOrganization(omar, next).organization).toBe('acme');
    });

    it('clears the choice for another account and for another server', () => {
        const otherPerson = { email: 'lena@example.com', apiUrl: 'https://api.example.com' };
        const otherServer = {
            email: 'omar@example.com',
            apiUrl: 'https://self-hosted.example.com',
        };

        expect(keepOrganization(omar, otherPerson)).toEqual(otherPerson);
        expect(keepOrganization(omar, otherServer)).toEqual(otherServer);
        expect(keepOrganization(null, otherPerson)).toEqual(otherPerson);
    });
});
