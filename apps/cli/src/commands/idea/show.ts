import { Command } from 'commander';
import chalk from 'chalk';
import { webAddress } from '../../services/web-address';
import { printMissingParts } from '../../utils/missing-parts';
import { plainText } from '../../utils/plain-text';
import { orNull, runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { fleetTable } from '../fleet/fleet-output';
import { loadIdea, type Idea } from './ideas';

interface IdeaWork {
    workId: string;
    workName: string | null;
    workSlug: string | null;
    kind: string;
}

interface IdeaDetail {
    idea: Idea;
    url: string;
    /** The Works that came of it, or null when only the owner may read them. */
    works: IdeaWork[] | null;
}

async function loadWorks(id: string): Promise<IdeaWork[] | null> {
    const answer = await orNull(
        fleetRequest<{ links: IdeaWork[] }>({
            method: 'GET',
            path: `/me/work-proposals/${id}/works`,
        }),
    );
    return answer?.links ?? null;
}

async function loadDetail(id: string): Promise<IdeaDetail> {
    const idea = await loadIdea(id);
    const [works, url] = await Promise.all([loadWorks(id), webAddress(`/ideas/${id}`)]);
    return { idea, url, works };
}

function describeStatus({ status, failureMessage }: Idea): string {
    if (status === 'failed' && failureMessage) {
        return `failed: ${plainText(failureMessage)}`;
    }
    return status;
}

function printDetail({ idea, url, works }: IdeaDetail): void {
    const facts = [['Status', describeStatus(idea)]];
    if (idea.suggestedKind) facts.push(['Kind', idea.suggestedKind]);
    if (idea.missionId) facts.push(['Mission', idea.missionId]);
    facts.push(['Id', idea.id], ['Address', url]);

    console.log(chalk.bold(plainText(idea.title)));
    console.log(fleetTable(facts.map(([name, value]) => [chalk.gray(`${name}:`), value])));
    console.log(`\n${plainText(idea.description)}`);
    if (works && works.length > 0) {
        console.log(chalk.bold('\nWorks'));
        const rows = works.map((work) => [
            work.workSlug ?? work.workId,
            plainText(work.workName ?? ''),
            work.kind,
        ]);
        console.log(fleetTable(rows));
    }
    printMissingParts([['Works', works]]);
}

const command = new Command('show')
    .description('Open an Idea with the Works that came of it')
    .argument('<idea>', 'Its id');

export const showCommand = addJsonOption(command).action(
    async (id: string, options: ScriptOptions) => {
        await runPlatformCommand(options, () => loadDetail(id), printDetail);
    },
);
