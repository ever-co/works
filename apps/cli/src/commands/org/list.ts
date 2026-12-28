import { Command } from 'commander';
import chalk from 'chalk';
import { chooseOrganization, PERSONAL_WORKSPACE } from '../../services/organization-scope';
import { handleFleetCliError } from '../../utils/error';
import { requireAuth } from '../auth';
import { emitFleetOk, fleetTable } from '../fleet/fleet-output';
import { loadOrganizations, OrganizationRow } from './organizations';

interface OrganizationList {
    /** The short name of the current organization, or null in the personal workspace. */
    current: string | null;
    organizations: OrganizationRow[];
}

function printOrganizations({ current, organizations }: OrganizationList): void {
    const mark = (slug: string | null) => (slug === current ? chalk.green('*') : ' ');
    const rows = [
        ['', 'SHORT NAME', 'NAME'],
        [mark(null), PERSONAL_WORKSPACE, 'Your personal workspace'],
        ...organizations.map(({ slug, name }) => [mark(slug), slug, name]),
    ];
    console.log(fleetTable(rows));

    const isMissing = current !== null && !organizations.some(({ slug }) => slug === current);
    if (isMissing) {
        console.log(
            chalk.yellow(
                `\nYou chose "${current}", which is not one of your organizations. Pick one with "works org use <short-name>".`,
            ),
        );
        return;
    }
    console.log(
        chalk.gray('\n* is where you work now. Change it with "works org use <short-name>".'),
    );
}

export const listCommand = new Command('list')
    .description('List your organizations and show the one you work in')
    .option('--json', 'Print one JSON object')
    .action(async (options: { json?: boolean }) => {
        const json = Boolean(options.json);
        const credentials = await requireAuth();
        try {
            const { slug } = chooseOrganization(credentials.organization);
            const organizations = await loadOrganizations();
            emitFleetOk(json, { current: slug, organizations }, printOrganizations);
        } catch (error) {
            handleFleetCliError(error, { json });
        }
    });
