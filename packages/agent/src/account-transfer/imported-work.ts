import type { ExportedWork } from './types';

/**
 * The owner an import gives a Work it makes, and looks the Work up by on the next import: the
 * owner in the file, else the person's user name.
 */
export function fileOwnerOf(dir: Pick<ExportedWork, 'owner'>, username: string): string {
    return dir.owner || username;
}

/** Whether the file carries website settings for the Work. */
export function hasSiteConfig(dir: ExportedWork): boolean {
    return Boolean(dir.siteConfig) && Object.keys(dir.siteConfig ?? {}).length > 0;
}

/** Whether the file carries a header or a footer for the Work's README. */
export function hasMarkdownTemplate(dir: ExportedWork): boolean {
    return Boolean(dir.markdownTemplate?.header || dir.markdownTemplate?.footer);
}

/** Whether the file carries anything for the Work's data repository. */
export function hasRepositoryContent(dir: ExportedWork): boolean {
    const hasItems = Boolean(dir.items?.length);
    const hasComparisons = Boolean(dir.comparisons?.length);
    return hasItems || hasComparisons || hasSiteConfig(dir) || hasMarkdownTemplate(dir);
}

/** The Work fields that tell whether anything but the import gave a Work a data repository. */
export interface ImportedWorkFields {
    owner?: string | null;
    dataRepositoryFullName?: string | null;
    generateStatus?: unknown;
    sourceRepository?: { relatedRepositories?: { data?: unknown } | null } | null;
}

/**
 * Whether a Work an earlier import made still waits for the content of its file, so that this
 * import may create its data repository as the first one could: that import did not move it
 * (`importedFromOwner` is still its owner), and nothing else gave it a data repository since,
 * none recorded, none linked under another name, no generation. A Work in use never does.
 */
export function awaitsImportedContent(
    work: ImportedWorkFields,
    importedFromOwner: string | null,
): boolean {
    const isMadeByImport = Boolean(importedFromOwner);
    const isUnmoved = importedFromOwner === work.owner;
    const hasRecordedRepository = Boolean(work.dataRepositoryFullName);
    const hasLinkedRepository = Boolean(work.sourceRepository?.relatedRepositories?.data);
    const wasGenerated = Boolean(work.generateStatus);
    const hasOtherRepository = hasRecordedRepository || hasLinkedRepository || wasGenerated;
    return isMadeByImport && isUnmoved && !hasOtherRepository;
}
