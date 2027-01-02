import { program } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import dotenv from 'dotenv';
import { authCommand } from './commands/auth';
import { orgCommand } from './commands/org';
import { addOrganizationOption } from './commands/org/organization-option';
import { workCommand } from './commands/work';
import { apps, unscopedAppCommands } from './commands/apps';
import { registerCommand } from './commands/work/register';
import { taskCommand } from './commands/task';
import { agentCommand } from './commands/agent';
import { inboxCommand } from './commands/inbox';
import { missionCommand } from './commands/mission';
import { ideaCommand } from './commands/idea';
import { pluginsCommand } from './commands/plugins';
import { registerKbCommands } from './commands/kb';
import { fleetCommand } from './commands/fleet';
import { completionCommand } from './commands/fleet/completion';
import { toolsCommand } from './commands/fleet/tools';
import { PROGRAM_NAME } from './utils/program-names';
import { runProgram } from './utils/run-program';
import { addVersionToCommands } from './utils/version-option';

// Load environment variables
dotenv.config({ debug: false, quiet: true });

const packageJson = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'package.json'), { encoding: 'utf-8' }),
);

program
    .name(PROGRAM_NAME)
    .description('Ever Works CLI - Open Work Builder Platform')
    .version(packageJson.version)
    .addHelpText('after', '\n`ever-works ...` does the same.');

// commands
program.addCommand(authCommand);
program.addCommand(orgCommand);
program.addCommand(workCommand);
program.addCommand(apps);
program.addCommand(taskCommand);
program.addCommand(agentCommand);
program.addCommand(inboxCommand);
program.addCommand(missionCommand);
program.addCommand(ideaCommand);
program.addCommand(pluginsCommand);
// `ever-works fleet …`: sessions (FL-04), commands (FL-12, `fleet commands run --on a,b -- <cmd>`) and
// checkouts (FL-14, `fleet checkouts list|get|create|sync|archive|delete`); FL-19 adds status, nodes,
// logs, services, processes, docker, ports, operations and tools, with `--json` and exits 0/1/2/124.
program.addCommand(fleetCommand);
// FL-19 P3: `ever-works completion <bash|zsh|fish>` — generated from the commands registered here.
program.addCommand(completionCommand);
registerKbCommands(program);

addOrganizationOption(program, [
    authCommand,
    orgCommand,
    completionCommand,
    registerCommand,
    toolsCommand,
    ...unscopedAppCommands,
]);
addVersionToCommands(program, packageJson.version);

runProgram(program, process.argv);
