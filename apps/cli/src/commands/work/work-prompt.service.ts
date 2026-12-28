import chalk from 'chalk';
import inquirer from 'inquirer';
import {
    WorkPromptService as BaseWorkPromptService,
    WorkSelection,
    WorkMemberRole,
    type Work,
} from '@ever-works/cli-shared';
import { loadAllWorks } from './works';

// Re-export types from shared package for convenience
export type {
    WorkInputData,
    MarkdownReadmeConfigDto,
    SlugConflictResolution,
    WorkSelection,
    Work,
    GitProviderChoice,
    DeployProviderChoice,
} from '@ever-works/cli-shared';

export { WorkMemberRole, GenerateStatusType } from '@ever-works/cli-shared';

/**
 * Check if the user's role allows editing (editor, manager, or owner).
 */
export function canEdit(role?: WorkMemberRole | string): boolean {
    return (
        !!role &&
        [WorkMemberRole.OWNER, WorkMemberRole.MANAGER, WorkMemberRole.EDITOR].includes(
            role as WorkMemberRole,
        )
    );
}

/**
 * Check if the user's role allows deletion (owner only).
 */
export function canDelete(role?: WorkMemberRole | string): boolean {
    return role === WorkMemberRole.OWNER;
}

const CANCEL = '__cancel__';

/** The ids of the Works with this text in their name or short name, all of them without a text. */
export function filterWorks(works: Work[], term: string | undefined): Set<string> {
    const text = (term ?? '').trim().toLowerCase();
    const found = works.filter((work) => {
        const isInName = work.name.toLowerCase().includes(text);
        const isInSlug = work.slug.toLowerCase().includes(text);
        return isInName || isInSlug;
    });
    return new Set(found.map((work) => work.id));
}

export class WorkPromptService extends BaseWorkPromptService {
    /** Asks which Work, out of every Work the person can open. */
    async promptWorkSelection(): Promise<WorkSelection> {
        const works = await this.loadWorks();
        if (!works) {
            return { work: null, cancelled: true };
        }
        if (works.length === 0) {
            return super.promptWorkSelection(works);
        }
        return this.searchWork(works);
    }

    private async loadWorks(): Promise<Work[] | null> {
        try {
            return await loadAllWorks();
        } catch (error) {
            console.error(chalk.red('Error fetching Works:'), error.message);
            console.log(chalk.yellow('\n⚠ Could not fetch Works from API.'));
            return null;
        }
    }

    private async searchWork(works: Work[]): Promise<WorkSelection> {
        const choices = works.map((work) => {
            const role = work.userRole || WorkMemberRole.OWNER;
            const roleLabel = this.formatRoleLabel(role, role !== WorkMemberRole.OWNER);
            return {
                name: `${work.name} ${chalk.gray(work.slug)} ${roleLabel}`,
                value: work.id,
                short: work.slug,
            };
        });
        const cancel = { name: chalk.gray('← Cancel'), value: CANCEL, short: 'cancel' };

        const { selectedWork } = await inquirer.prompt([
            {
                type: 'search',
                name: 'selectedWork',
                message: 'Select a Work (type to search):',
                source: (term: string | undefined) => {
                    const found = filterWorks(works, term);
                    return [...choices.filter((choice) => found.has(choice.value)), cancel];
                },
                pageSize: 15,
            },
        ]);

        const work = works.find((candidate) => candidate.id === selectedWork);
        if (!work) {
            return { work: null, cancelled: true };
        }
        const role = work.userRole || WorkMemberRole.OWNER;
        return { work, cancelled: false, role, isShared: role !== WorkMemberRole.OWNER };
    }

    /**
     * Generate an incremented slug for conflict resolution
     */
    generateIncrementedSlug(baseSlug: string, increment: number): string {
        return `${baseSlug}-${increment}`;
    }
}
