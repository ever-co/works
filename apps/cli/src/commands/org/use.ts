import { Command } from 'commander';
import chalk from 'chalk';
import {
    chooseOrganization,
    ORGANIZATION_VARIABLE,
    parseOrganization,
    PERSONAL_WORKSPACE,
} from '../../services/organization-scope';
import { handleCliError } from '../../utils/error';
import { requireAuth } from '../auth';
import { CredentialsService } from '../auth/credentials.service';
import { loadOrganizations } from './organizations';

async function usePersonalWorkspace(): Promise<void> {
    await CredentialsService.update({ organization: undefined });
    console.log(chalk.green('✓ You now work in your personal workspace.'));
}

async function useOrganization(slug: string): Promise<void> {
    const organizations = await loadOrganizations();
    const chosen = organizations.find((organization) => organization.slug === slug);
    if (!chosen) {
        const names = organizations.map((organization) => organization.slug).join(', ') || 'none';
        throw new Error(`You have no organization "${slug}". Your organizations: ${names}.`);
    }
    await CredentialsService.update({ organization: chosen.slug });
    console.log(
        chalk.green(`✓ You now work in the organization "${chosen.slug}" (${chosen.name}).`),
    );
    console.log(chalk.gray(`"works org use ${PERSONAL_WORKSPACE}" takes you back.`));
}

/** The variable wins over the saved choice, so the person has to hear that it is still set. */
function warnAboutVariable(slug: string | null): void {
    const current = chooseOrganization(slug ?? undefined);
    if (current.source !== 'variable' || current.slug === slug) {
        return;
    }
    const place = current.slug ?? PERSONAL_WORKSPACE;
    console.log(
        chalk.yellow(
            `⚠ ${ORGANIZATION_VARIABLE} is set to "${place}" and wins over this choice until you unset it.`,
        ),
    );
}

export const useCommand = new Command('use')
    .description(`Choose the organization you work in, or "${PERSONAL_WORKSPACE}"`)
    .argument('<short-name>', `Short name from "works org list", or "${PERSONAL_WORKSPACE}"`)
    .action(async (shortName: string) => {
        await requireAuth();
        try {
            const slug = parseOrganization(shortName, 'works org use');
            if (slug) {
                await useOrganization(slug);
            } else {
                await usePersonalWorkspace();
            }
            warnAboutVariable(slug);
        } catch (error) {
            handleCliError(error);
            process.exit(1);
        }
    });
