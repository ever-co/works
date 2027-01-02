import { attachedFilesBlock } from '../utils/attached-files';
import type { AttachedFileReader, AttachedFileRun } from './agent-tools-attached-file';

/**
 * The end of the system message of a run: the files of the Tasks above its Task, of the Mission
 * and the Idea it works for and of the Agent. Null when there are none.
 */
export async function describeStandingFiles(
    reader: AttachedFileReader,
    run: AttachedFileRun,
): Promise<string | null> {
    const places = await reader.standingFilesOf(run);
    const blocks = places
        .map(({ place, files }) => attachedFilesBlock(files, place))
        .filter((block) => block !== null);
    if (blocks.length === 0) return null;
    return ['# FILES', ...blocks].join('\n\n');
}
