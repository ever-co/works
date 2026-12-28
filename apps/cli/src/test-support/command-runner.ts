import type { Command } from 'commander';
import { afterEach, beforeEach, vi } from 'vitest';

class Exit extends Error {
    constructor(readonly code: number) {
        super(`exit ${code}`);
    }
}

/** The one object `--json` prints. */
interface PrintedJson {
    ok: boolean;
    data: Record<string, unknown>;
    error: { code: string; hint: string; details: Record<string, unknown> };
}

export interface CommandResult {
    code: number;
    /** Empty when the command printed no JSON. */
    json: PrintedJson;
    /** What a person reads, on both outputs. */
    text: string;
}

/** An answer of the platform with an HTTP error status. */
export function refusal(status: number, data: object): Error {
    return Object.assign(new Error('refused'), { response: { status, data } });
}

/** Runs a command as if typed, and gives back its exit code and what it printed. */
export function useCommandRunner() {
    let output: string;
    let printed: string[];

    beforeEach(() => {
        const print = (...parts: unknown[]) => {
            printed.push(parts.join(' '));
        };
        vi.spyOn(console, 'log').mockImplementation(print);
        vi.spyOn(console, 'error').mockImplementation(print);
        vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
            output += String(text);
            return true;
        });
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new Exit(Number(code));
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    return async function run(command: Command, ...args: string[]): Promise<CommandResult> {
        output = '';
        printed = [];
        let code = 0;
        try {
            await command.parseAsync(args, { from: 'user' });
        } catch (error) {
            if (!(error instanceof Exit)) throw error;
            code = error.code;
        }
        let json = {} as PrintedJson;
        if (output) {
            json = JSON.parse(output);
        }
        return { code, json, text: printed.join('\n') };
    };
}
