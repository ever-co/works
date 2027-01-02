/** The option names of the plural whose options start at `from`: `=0`, `one`, `other`. */
function optionNames(message: string, from: number): string[] {
    const names: string[] = [];
    let depth = 0;
    let name = '';
    for (const character of message.slice(from)) {
        if (character === '{') {
            if (depth === 0) {
                names.push(name.trim());
                name = '';
            }
            depth += 1;
        } else if (character === '}') {
            depth -= 1;
        } else if (depth === 0) {
            name += character;
        }
        if (depth < 0) {
            break;
        }
    }
    return names;
}

/** They select every plural form the supported languages use for whole numbers below one million. */
const PLURAL_SAMPLES = [0, 1, 2, 3, 5, 11, 21, 100];

/** The plural forms `locale` uses that a plural of the message leaves out. */
export function missingPluralForms(message: string, locale: string): string[] {
    const rules = new Intl.PluralRules(locale);
    const missing = new Set<string>();
    for (const start of message.matchAll(/\{\s*[A-Za-z0-9_]+\s*,\s*plural\s*,/g)) {
        const names = optionNames(message, start.index + start[0].length);
        // Every plural needs "other", which Polish, Russian and Ukrainian use for fractions only.
        if (!names.includes('other')) {
            missing.add('other');
        }
        for (const sample of PLURAL_SAMPLES) {
            const form = rules.select(sample);
            const isWritten = names.includes(form) || names.includes(`=${sample}`);
            if (!isWritten) {
                missing.add(form);
            }
        }
    }
    return [...missing];
}
