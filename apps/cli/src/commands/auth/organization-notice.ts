import chalk from 'chalk';
import type { Credentials } from './credentials.service';

/** Says after a sign-in where the person works now, when they had chosen an organization. */
export function printOrganizationAfterSignIn(
    previous: Credentials | null,
    current: Credentials,
): void {
    if (current.organization) {
        console.log(chalk.gray(`You keep working in the organization "${current.organization}".`));
        return;
    }
    if (current.email || !previous?.organization) {
        return;
    }
    // A session without an e-mail does not say who signed in, so the choice could not be kept.
    const { organization } = previous;
    console.log(
        chalk.yellow(
            `  You work in your personal workspace now. "works org use ${organization}" takes you back to "${organization}".`,
        ),
    );
}
