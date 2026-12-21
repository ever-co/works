import type { Command } from 'commander';

export function runProgram(program: Command, argv: string[]): void {
    // Parse arguments
    program.parse(argv);

    // Show help if no command provided
    if (!argv.slice(2).length) {
        program.outputHelp();
        process.exit(0);
    }
}
