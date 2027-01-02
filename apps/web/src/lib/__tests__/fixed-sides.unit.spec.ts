import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Arabic and Hebrew pages start on the right, so a gap, an edge or a corner that names "left" or
 * "right" ends up on the wrong side there. The classes that follow the page are `ms-`, `me-`,
 * `ps-`, `pe-`, `start-`, `end-`, `text-start`, `border-s`, `rounded-e` and so on.
 */
const SOURCE = join(__dirname, '../..');

const VALUE = String.raw`(?:\d[\w./]*|px|auto|full|none|xs|sm|md|lg|\d?xl|\[[^\]\s]+\])`;
const PREFIX = String.raw`(?<=[\s'"\x60:!])-?`;
const END = String.raw`(?=[\s'"\x60!])`;
const FIXED_SIDE = new RegExp(
    `${PREFIX}(?:${[
        `(?:scroll-)?[mp][lr]-${VALUE}`,
        `(?:left|right)-${VALUE}`,
        String.raw`(?:border|rounded)-[lr](?:-[\w/[\]-]+)?`,
        String.raw`rounded-[tb][lr](?:-[\w[\]-]+)?`,
        'text-(?:left|right)',
        '(?:float|clear)-(?:left|right)',
    ].join('|')})${END}`,
    'g',
);

/** The middle of a box is the same from both sides, once the box is moved back by half. */
const MIDDLE = /^-?(?:left|right)-1\/2$/;

const PICTURE = 'It lies on a picture of a screen, and that picture does not turn.';

/** What stays where it is in every language, with the reason. */
const STAYS: Record<string, { classes: string[]; reason: string }> = {
    'components/common/composer/AttachmentPreview.tsx': {
        classes: ['left-2', 'left-4', 'right-2', 'right-4'],
        reason: 'The arrows of the picture viewer sit on the side of their arrow key.',
    },
    'components/computer/ComputerBriefOverlay.tsx': { classes: ['left-3'], reason: PICTURE },
    'components/computer/ComputerWatermark.tsx': { classes: ['right-3'], reason: PICTURE },
    'components/fleet/desktop/DesktopRecordings.tsx': { classes: ['right-3'], reason: PICTURE },
    'components/fleet/desktop/DesktopTab.tsx': { classes: ['right-3'], reason: PICTURE },
    'components/fleet/ports/PreviewPane.tsx': { classes: ['right-3'], reason: PICTURE },
    'components/layout/AuthLayout.tsx': {
        classes: ['left-0'],
        reason: 'A background picture over the whole width.',
    },
    'components/teams/OrgChartClient.tsx': {
        classes: ['left-0', 'left-0'],
        reason: 'The chart counts its places from the left corner of the canvas.',
    },
    'components/works/detail/settings/DirectoryChatSettings.tsx': {
        classes: ['float-left'],
        reason: 'Any float makes the legend part of the row, the side has no effect in a row.',
    },
};

function namesBothSides(line: string): boolean {
    return line.includes('rtl:');
}

function fixedSides(text: string): string[] {
    return text
        .split('\n')
        .filter((line) => !namesBothSides(line))
        .flatMap((line) => line.match(FIXED_SIDE) ?? [])
        .filter((name) => !MIDDLE.test(name));
}

function sourceFiles(): string[] {
    return readdirSync(SOURCE, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
        .filter((entry) => !/\.(?:spec|test)\./.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name));
}

const found = Object.fromEntries(
    sourceFiles()
        .map((file) => {
            const path = relative(SOURCE, file).split(sep).join('/');
            return [path, fixedSides(readFileSync(file, 'utf8'))] as const;
        })
        .filter(([, classes]) => classes.length > 0),
);

describe('the sides of the web app', () => {
    it('follow the reading direction, except where a side is fixed for a reason', () => {
        const stays = Object.fromEntries(
            Object.entries(STAYS).map(([path, { classes }]) => [path, classes]),
        );

        expect(found).toEqual(stays);
    });

    it.each([
        ['className="ml-2 flex"', ['ml-2']],
        ['className="flex sm:-mr-1.5"', ['-mr-1.5']],
        ["'absolute right-[5px]'", ['right-[5px]']],
        ['className="border-l-4 rounded-tr-lg"', ['border-l-4', 'rounded-tr-lg']],
        ["cn('text-right', open)", ['text-right']],
    ])('finds the fixed side in %s', (line, expected) => {
        expect(fixedSides(line)).toEqual(expected);
    });

    it.each([
        'className="ms-2 pe-4 start-0 text-end border-s rounded-e"',
        'className="absolute left-1/2 -translate-x-1/2"',
        'className="text-left rtl:text-right"',
        "panelPosition: 'right-end'",
        "href: '/docs/left-hand-side'",
    ])('leaves %s alone', (line) => {
        expect(fixedSides(line)).toEqual([]);
    });

    it('slides the panels at the end of the page in from that side', () => {
        const panels = ['dashboard/HelpDrawer.tsx', 'whats-new/WhatsNewPanel.tsx'];

        for (const panel of panels) {
            const text = readFileSync(join(SOURCE, 'components', panel), 'utf8');
            expect(text.match(/"translate-x-full[^"]*"/g)).toEqual([
                '"translate-x-full rtl:-translate-x-full"',
                '"translate-x-full rtl:-translate-x-full"',
            ]);
        }
    });
});
