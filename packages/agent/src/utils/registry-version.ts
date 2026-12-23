import { validRange } from 'semver';

const OTHER_SOURCE = /[:/\\]|^\.|\.(?:tgz|tar|tar\.gz)$/i;
const TAG = /^[\w.!~*'()-]+$/;

/**
 * Whether npm takes `text` as a version, a range or a tag of a package in the registry.
 * Other sources are ruled out first, as npm does, because `validRange` skips parts it cannot read.
 */
export function isRegistryVersion(text: string): boolean {
    if (OTHER_SOURCE.test(text)) return false;

    const spec = text.trim();
    const isVersionOrRange = validRange(spec, true) !== null;
    const isTag = TAG.test(spec);
    return isVersionOrRange || isTag;
}
