import { Command } from 'commander';
import chalk from 'chalk';
import { webAddress } from '../../services/web-address';
import { printMissingParts } from '../../utils/missing-parts';
import { plainText } from '../../utils/plain-text';
import { orNull, runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { describeBudget, type Budget } from '../agent/budget';
import { fleetRequest } from '../fleet/fleet-client';
import { fleetTable } from '../fleet/fleet-output';
import { loadMission, type Mission } from './missions';

interface MissionWork {
    workId: string;
    workName: string | null;
    workSlug: string | null;
    /** What the Mission does with the Work: `created`, `improves` and so on. */
    relation: string;
}

interface MissionDetail {
    mission: Mission;
    url: string;
    /** Null when only the owner may read it. */
    budget: Budget | null;
    /** Null for the same reason. */
    works: MissionWork[] | null;
}

async function loadWorks(id: string): Promise<MissionWork[] | null> {
    const answer = await orNull(
        fleetRequest<{ relations: MissionWork[] }>({
            method: 'GET',
            path: `/me/missions/${id}/works`,
        }),
    );
    return answer?.relations ?? null;
}

async function loadDetail(id: string): Promise<MissionDetail> {
    const mission = await loadMission(id);
    const [budget, works, url] = await Promise.all([
        orNull(fleetRequest<Budget>({ method: 'GET', path: `/me/missions/${id}/budget` })),
        loadWorks(id),
        webAddress(`/missions/${id}`),
    ]);
    return { mission, url, budget, works };
}

function describeStatus({ status, outcome }: Mission): string {
    if (!outcome) {
        return status;
    }
    return `${status}, ${outcome}`;
}

function describeIdeas({ autoBuildWorks }: Mission): string {
    if (autoBuildWorks) {
        return 'built without asking you';
    }
    return 'wait for you to build them';
}

function printDetail({ mission, url, budget, works }: MissionDetail): void {
    const facts = [
        ['Status', describeStatus(mission)],
        ['Runs', mission.schedule ?? 'once'],
        ['Its Ideas', describeIdeas(mission)],
    ];
    if (budget) facts.push(['Budget', describeBudget(budget)]);
    facts.push(['Id', mission.id], ['Address', url]);

    console.log(chalk.bold(plainText(mission.title)));
    console.log(fleetTable(facts.map(([name, value]) => [chalk.gray(`${name}:`), value])));
    console.log(`\n${plainText(mission.description)}`);
    if (works && works.length > 0) {
        console.log(chalk.bold('\nWorks'));
        const rows = works.map((work) => [
            work.workSlug ?? work.workId,
            plainText(work.workName ?? ''),
            work.relation,
        ]);
        console.log(fleetTable(rows));
    }
    printMissingParts([
        ['budget', budget],
        ['Works', works],
    ]);
}

const command = new Command('show')
    .description('Open a Mission with its budget and its Works')
    .argument('<mission>', 'Its id');

export const showCommand = addJsonOption(command).action(
    async (id: string, options: ScriptOptions) => {
        await runPlatformCommand(options, () => loadDetail(id), printDetail);
    },
);
