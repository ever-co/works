// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE_DIR = join(__dirname, '..');
const DOCKER_IGNORE = join(SOURCE_DIR, '../../../.dockerignore');

/** A line like `**` + `/build` leaves out everything with that name, wherever it lies. */
const LEFT_OUT_EVERYWHERE = /^\*\*\/([\w.-]+)$/;

function namesLeftOutOfTheImage(): Set<string> {
    const lines = readFileSync(DOCKER_IGNORE, 'utf8').split(/\r?\n/);
    const names = lines.map((line) => LEFT_OUT_EVERYWHERE.exec(line.trim())?.[1]);
    return new Set(names.filter((name) => name !== undefined));
}

describe('the source in the web image', () => {
    // No pull request builds the image, so a missing file would only show in the deployment.
    it('has every file of this checkout', () => {
        const leftOut = namesLeftOutOfTheImage();
        expect(leftOut).toContain('build');

        const entries = readdirSync(SOURCE_DIR, { recursive: true, withFileTypes: true });
        const files = entries.filter((entry) => entry.isFile());
        const paths = files.map((entry) =>
            relative(SOURCE_DIR, join(entry.parentPath, entry.name)),
        );
        const missing = paths.filter((path) => path.split(sep).some((part) => leftOut.has(part)));

        expect(missing).toEqual([]);
    });
});
