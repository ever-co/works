import type { ItemData } from '@ever-works/contracts';
import type { DataRepository } from '../generators/data-generator/data-repository';
import { isHttpSourceUrl } from '../generators/data-generator/item-relations-fill';
import { isPublishedOnOwnSite } from '../generators/site-content/site-path';

function defaultLines(item: Pick<ItemData, 'name' | 'description'>): string {
    return `# ${item.name}\n\n${item.description}`;
}

/** The article of an item that was sent without one. A page of the Work's own site has no link to print. */
export function defaultArticle(
    item: Pick<ItemData, 'name' | 'description' | 'source_url'>,
    kind: string | null | undefined,
): string {
    const lines = defaultLines(item);
    const hasNoLink = isPublishedOnOwnSite(kind) && !isHttpSourceUrl(item.source_url);
    if (hasNoLink) {
        return lines;
    }
    return `${lines}\n\n[${item.source_url}](${item.source_url})`;
}

/** Whether the article is only the lines made from the item's name, description and source. */
export function isDefaultArticle(
    article: string,
    item: Pick<ItemData, 'name' | 'description'>,
): boolean {
    const text = article.trim();
    const lines = defaultLines(item);
    if (text === lines.trim()) {
        return true;
    }
    const defaultStart = `${lines}\n\n[`;
    if (!text.startsWith(defaultStart)) {
        return false;
    }
    const link = text.slice(defaultStart.length);
    return !link.includes('\n');
}

/** Whether one of the lines a default article is made of differs between the two. */
export function hasOtherArticleLines(before: ItemData, after: ItemData): boolean {
    const isSameName = before.name === after.name;
    const isSameDescription = before.description === after.description;
    const isSameSource = before.source_url === after.source_url;
    return !(isSameName && isSameDescription && isSameSource);
}

/**
 * An item without an article of its own has a file made from its name, description and source.
 * It is made again when one of them changed, or the site would go on showing the old ones.
 *
 * `before` has to be the item as `getItem` reads it, with the text of its file when it has one.
 * The answer is `false` when the file could not be read, so it may still show the old lines.
 */
export async function renewDefaultArticle(
    data: DataRepository,
    before: ItemData,
    after: ItemData,
    slug: string,
    kind: string | null | undefined,
): Promise<boolean> {
    const text = before.markdown?.trim() ?? '';
    const hasOwnText = text !== '' && !isDefaultArticle(text, before);
    if (hasOwnText || !hasOtherArticleLines(before, after)) {
        return true;
    }
    const article = await data.getMarkdown(slug).catch(() => null);
    if (article === null) {
        return false;
    }
    if (article?.trim()) {
        await data.writeItemMarkdown({ ...after, slug }, defaultArticle(after, kind));
    }
    return true;
}
