import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(__dirname, '..', '..');

/** A text of a person, an Agent or a plugin that stands alone in its element: `<p className="…">{doc.description}`. */
const WRITTEN_TEXT =
    /<(?!code\b|bdi\b)\w+\b[^>]*>\s*\{(\w+(?:\??\.\w+)*\??\.(?:body|description|errorMessage|rationale|summary))\s*(?:\}|\?\?|\|\|)/g;

/** Texts under the same names that the app translates, or whose paragraph chooses for them. */
const OTHER_TEXTS = new Set([
    'components/command-palette/PaletteConfirm.tsx: confirmation.body',
    'components/fleet/git/UseMyIdentityButton.tsx: proposal?.summary',
    'components/fleet/machine/ConfirmActionDialog.tsx: model.body',
    'components/fleet/sessions/CleanUpButton.tsx: confirm.summary',
    'components/onboarding/steps/PluginsCatalogStep.tsx: card.description',
    'components/onboarding/steps/WelcomeStep.tsx: feature.description',
    'components/settings/JobRuntimeCredentialsForm.tsx: text.description',
    'components/settings/PluginOnboardingWizard.tsx: copy.description',
    'components/settings/PluginOnboardingWizard.tsx: currentStep.description',
    'components/templates/TemplatesCatalog.tsx: template.description',
    'components/works/detail/deploy/app/AppEnvValueDialog.tsx: entry.description',
]);

function componentsIn(folder: string): string[] {
    return readdirSync(join(SOURCE, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .filter((entry) => entry.name.endsWith('.tsx') && !entry.name.includes('.spec.'))
        .map((entry) => join(entry.parentPath, entry.name));
}

function writtenTexts(file: string) {
    const path = relative(SOURCE, file).split(sep).join('/');
    const elements = [...readFileSync(file, 'utf8').matchAll(WRITTEN_TEXT)];

    return elements.map(([element, value]) => ({
        place: `${path}: ${value}`,
        choosesItsDirection: /\bdir=/.test(element),
    }));
}

/**
 * On an Arabic page the message "Nothing will run on it until it is back." put
 * its full stop before its first word.
 */
describe('a written text on a right-to-left page', () => {
    const texts = [...componentsIn('components'), ...componentsIn('app')]
        .flatMap(writtenTexts)
        .filter((text) => !OTHER_TEXTS.has(text.place));

    it('finds the texts of the whole app', () => {
        expect(texts.length).toBeGreaterThan(50);
    });

    it('reads in the order of its own language', () => {
        const inTheOrderOfThePage = texts.filter((text) => !text.choosesItsDirection);

        expect(inTheOrderOfThePage.map((text) => text.place)).toEqual([]);
    });

    it('does so for every paragraph of a Markdown text', () => {
        const styles = readFileSync(join(SOURCE, 'app/[locale]/globals.css'), 'utf8');

        expect(styles).toMatch(
            /\.prose :is\(p, li, h1, h2, h3, h4, h5, h6\) \{\s*unicode-bidi: plaintext;\s*\}/,
        );
    });

    it('leaves a paragraph of a Markdown text where its author aligned it', () => {
        const styles = readFileSync(join(SOURCE, 'app/[locale]/globals.css'), 'utf8');

        expect(styles).toMatch(
            /\.prose :is\(p, li, h1, h2, h3, h4, h5, h6\):not\(\[align\]\) \{\s*text-align: -webkit-match-parent;\s*text-align: match-parent;/,
        );
    });

    it('starts the hint of an empty Markdown field where its text will start', () => {
        const styles = readFileSync(join(SOURCE, 'app/[locale]/globals.css'), 'utf8');

        expect(styles).toMatch(
            /\[dir='rtl'\] \.ew-markdown-field-rich \.tiptap p\.is-editor-empty:first-child::before \{\s*float: right;\s*\}/,
        );
    });
});
