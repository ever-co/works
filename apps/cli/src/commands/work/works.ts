import { WorkMemberRole, type Work } from '@ever-works/cli-shared';
import { getApiService } from '../../services/api.service';
import { WEB_URL } from '../../utils/constants';
import { CommandRefusal } from '../../utils/script-command';
import { FLEET_CLI_UUID } from '../fleet/fleet-output';

const PAGE_SIZE = 100;

/** Every Work the person can open, page after page. */
export async function loadAllWorks(search?: string): Promise<Work[]> {
    const apiService = getApiService();
    const works = new Map<string, Work>();
    let offset = 0;
    while (true) {
        const page = await apiService.getWorks({ limit: PAGE_SIZE, offset, search });
        const rows = page.works ?? [];
        rows.forEach((work) => works.set(work.id, work));
        offset += rows.length;

        const isLastPage = rows.length === 0 || offset >= page.total;
        if (isLastPage) {
            return [...works.values()];
        }
    }
}

/** The Work a person names on the command line, by its id or by its short name. */
export async function findWork(reference: string): Promise<Work> {
    const name = reference.trim().toLowerCase();
    if (FLEET_CLI_UUID.test(name)) {
        const { work } = await getApiService().getWork(name);
        return work;
    }

    const candidates = await loadAllWorks(name);
    const matches = candidates.filter((work) => work.slug.toLowerCase() === name);
    if (matches.length === 0) {
        throw new CommandRefusal(
            'not_found',
            `You have no Work with the short name "${reference}". "works work list --all" shows them.`,
        );
    }
    if (matches.length > 1) {
        // A short name is unique per account only, and a shared Work comes from another account.
        const ids = matches.map((work) => `${work.id} (${work.owner})`).join(', ');
        throw new CommandRefusal(
            'invalid',
            `${matches.length} Works have the short name "${reference}". Use the id instead: ${ids}.`,
            { ids: matches.map((work) => work.id) },
        );
    }
    return matches[0];
}

/** The id of a Work, for the commands that send nothing else. An id costs no request. */
export async function resolveWorkId(reference: string): Promise<string> {
    if (FLEET_CLI_UUID.test(reference)) {
        return reference;
    }
    const work = await findWork(reference);
    return work.id;
}

/** What `--json` prints about a Work: only what a script can act on, under names that stay. */
export function describeWork(work: Work) {
    return {
        id: work.id,
        slug: work.slug,
        name: work.name,
        description: work.description,
        owner: work.owner,
        role: work.userRole ?? WorkMemberRole.OWNER,
        website: work.website ?? null,
        generationStatus: work.generateStatus?.status ?? null,
        generationError: work.generateStatus?.error ?? null,
        deployProvider: work.deployProvider ?? null,
        deploymentState: work.deploymentState ?? null,
        deploymentStartedAt: work.deploymentStartedAt ?? null,
    };
}

/** Where the Work opens in the web application. */
export function addressOf(workId: string, organization: string | null): string {
    if (organization) {
        return `${WEB_URL}/org/${organization}/works/${workId}`;
    }
    return `${WEB_URL}/works/${workId}`;
}
