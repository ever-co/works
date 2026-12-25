import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';

const require = createRequire(import.meta.url);

/** The code of the installed Next.js that turns the answer of a server action into an error. */
const nextSource = readFileSync(
    require.resolve('next/dist/client/components/router-reducer/reducers/server-action-reducer.js'),
    'utf8',
);

function textInNext(pattern: RegExp): string {
    const [, text] = nextSource.match(pattern) ?? [];
    if (!text) throw new Error(`The installed Next.js no longer has ${pattern}`);
    return text;
}

/** Something in front of the web app answered with its own page. */
export function gatewayPageError(): Error {
    return new Error(textInNext(/'(An unexpected response was received[^']*)'/));
}

/** The page was opened before a new version of the web app. */
export function outdatedPageError(): Error {
    const text = textInNext(/UnrecognizedActionError\(`([^`]*)`\)/);
    const written = text.replace('${actionId}', '7f3a').replaceAll('\\n', '\n');
    return new UnrecognizedActionError(written);
}
