import type { OrganizationResponse } from '@ever-works/contracts/api';
import { getHttpClient } from '../../services/http-client';

export interface OrganizationRow {
    id: string;
    /** The short name: what `works org use` and `--org` take. */
    slug: string;
    name: string;
}

export async function loadOrganizations(): Promise<OrganizationRow[]> {
    const { data } = await getHttpClient().get<OrganizationResponse[]>('/organizations');
    return data.map((organization) => ({
        id: organization.id,
        slug: organization.slug,
        name: organization.displayName || organization.legalName || organization.slug,
    }));
}
