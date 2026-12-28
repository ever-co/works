/** A signed-in place in words a person knows. `null` where the text does not say. */
export interface UserAgentDescription {
    browser: string | null;
    system: string | null;
}

type NamedPattern = readonly [name: string, pattern: RegExp];

/** In this order: most browsers also carry the names of the ones they descend from. */
const BROWSERS: readonly NamedPattern[] = [
    ['Ever Works CLI', /^ever-works-cli/],
    ['Microsoft Edge', /Edg(e|A|iOS)?\//],
    ['Opera', /OPR\/|Opera/],
    ['Samsung Internet', /SamsungBrowser\//],
    ['Firefox', /Firefox\/|FxiOS\//],
    ['Chrome', /Chrome\/|Chromium\/|CriOS\//],
    ['Safari', /Version\/.*Safari\//],
];

/** In this order: phones name the desktop system they descend from as well. */
const SYSTEMS: readonly NamedPattern[] = [
    ['iPhone', /iPhone/],
    ['iPad', /iPad/],
    ['Android', /Android/],
    ['Windows', /Windows/],
    ['ChromeOS', /CrOS/],
    ['macOS', /Macintosh|Mac OS X/],
    ['Linux', /Linux/],
];

function firstMatch(text: string, patterns: readonly NamedPattern[]): string | null {
    const match = patterns.find(([, pattern]) => pattern.test(text));
    return match ? match[0] : null;
}

/** The browser and the system behind a stored `User-Agent` text. */
export function describeUserAgent(userAgent: string | null | undefined): UserAgentDescription {
    const text = userAgent ?? '';
    return {
        browser: firstMatch(text, BROWSERS),
        system: firstMatch(text, SYSTEMS),
    };
}
