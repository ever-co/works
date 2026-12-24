import type { ExportedWork } from './types';

/**
 * The owner an import gives a Work it makes, and looks the Work up by on the next import: the
 * owner in the file, else the person's user name.
 */
export function fileOwnerOf(dir: Pick<ExportedWork, 'owner'>, username: string): string {
    return dir.owner || username;
}

/** Whether the file carries anything for the Work's data repository. */
export function hasRepositoryContent(dir: ExportedWork): boolean {
    const hasItems = Boolean(dir.items?.length);
    const hasComparisons = Boolean(dir.comparisons?.length);
    const hasSiteConfig = Boolean(dir.siteConfig) && Object.keys(dir.siteConfig ?? {}).length > 0;
    const hasMarkdownTemplate = Boolean(
        dir.markdownTemplate?.header || dir.markdownTemplate?.footer,
    );
    return hasItems || hasComparisons || hasSiteConfig || hasMarkdownTemplate;
}
