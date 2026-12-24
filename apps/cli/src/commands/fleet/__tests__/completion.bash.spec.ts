import { spawnSync } from 'node:child_process';
import { Command } from 'commander';
import { describe, expect, it } from 'vitest';
import { completionScript, completionTree } from '../completion';

/** The script needs associative arrays. macOS still comes with bash 3.2, which has none. */
const OLDEST_BASH = 4;

function runInBash(script: string) {
    return spawnSync('bash', ['--noprofile', '--norc', '-s'], { input: script, encoding: 'utf8' });
}

function hasUsableBash(): boolean {
    const { stdout } = runInBash('type complete > /dev/null && echo "${BASH_VERSINFO[0]}"');
    return Number(stdout) >= OLDEST_BASH;
}

function program(): Command {
    const work = new Command('work')
        .addCommand(new Command('list').alias('ls').option('--limit <n>').option('--json'))
        .addCommand(new Command('delete').option('--yes'));
    return new Command('ever-works').addCommand(work).addCommand(new Command('fleet'));
}

/** Loads the script and presses Tab behind the last of these words, `''` for one not begun yet. */
function pressTab(typed: string[]) {
    const words = typed.map((word) => `'${word}'`).join(' ');
    const { stdout, stderr } = runInBash(
        [
            completionScript('bash', completionTree(program())),
            // Answers `complete -F <function> ever-works`.
            'set -- $(complete -p ever-works)',
            `COMP_WORDS=(ever-works ${words})`,
            `COMP_CWORD=${typed.length}`,
            '"$3"',
            'echo "${COMPREPLY[*]}"',
        ].join('\n'),
    );
    return { offered: stdout.trim().split(' '), errors: stderr };
}

it('writes no row with an empty key, which bash refuses', () => {
    const script = completionScript('bash', completionTree(program()));

    expect(script).toContain("_words['/']='work fleet --help'");
    expect(script).not.toContain("_words['']");
});

const isBashUsable = hasUsableBash();
const title = isBashUsable
    ? 'completion loaded in bash'
    : `completion loaded in bash (skipped: no bash ${OLDEST_BASH} or newer on this machine)`;

describe.skipIf(!isBashUsable)(title, () => {
    it.each([
        ['nothing typed yet', [''], ['work', 'fleet', '--help']],
        ['a whole command', ['work'], ['work']],
        ['the word after a command', ['work', ''], ['list', 'ls', 'delete', '--help']],
        ['the beginning of a word', ['work', 'li'], ['list']],
        ['an option', ['work', 'list', '--li'], ['--limit']],
        ['an option after another one', ['work', 'ls', '--json', '--l'], ['--limit']],
        ['an empty word in between', ['', 'wo'], ['work']],
    ])('offers what fits: %s', (_case, typed, expected) => {
        expect(pressTab(typed)).toEqual({ offered: expected, errors: '' });
    });
});
