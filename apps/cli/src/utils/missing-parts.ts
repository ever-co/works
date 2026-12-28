import chalk from 'chalk';

/** What the platform refused, by its name: an empty place must not read as "there is none". */
export function printMissingParts(parts: [string, unknown][]): void {
    const names = parts.filter(([, part]) => part === null).map(([name]) => name);
    if (names.length > 0) {
        console.log(chalk.gray(`\nThe platform did not show you: ${names.join(', ')}.`));
    }
}
