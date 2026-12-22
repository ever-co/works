import { checkTranslatedStrings } from './translated-strings-check';

/**
 * The demo login, the strip over a demo workspace, its limits and the sign-up page of the demo were in
 * English on every translated page.
 */
checkTranslatedStrings({
    name: 'demo strings',
    roots: ['demo'],
    minimumLeaves: 26,
});
