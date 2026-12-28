import { posix } from 'node:path';
import { readXml } from './xml-events';
import type { ZipFile } from './zip-file';

const CHAPTER_TYPES = new Set(['application/xhtml+xml', 'text/html']);

/** The chapters of a book as HTML, in reading order, unpacked one by one. */
export async function* readEpubChapters(zip: ZipFile): AsyncGenerator<string> {
    const packagePath = await packagePathOf(zip);
    const packageXml = await zip.text(packagePath);
    if (packageXml === null) throw new Error('the book has no table of its chapters');

    for (const href of chapterLinksOf(packageXml)) {
        const chapter = await zip.text(posix.join(posix.dirname(packagePath), href));
        if (chapter !== null) yield visibleHtmlOf(chapter);
    }
}

async function packagePathOf(zip: ZipFile): Promise<string> {
    const container = await zip.text('META-INF/container.xml');
    if (container === null) throw new Error('the file is no book');
    let packagePath = '';
    readXml(container, {
        open(name, attributes) {
            const isFirst = localName(name) === 'rootfile' && packagePath === '';
            if (isFirst) packagePath = attributes['full-path'] ?? '';
        },
    });
    return packagePath;
}

function chapterLinksOf(packageXml: string): string[] {
    const linkOfId = new Map<string, string>();
    const reading: string[] = [];
    readXml(packageXml, {
        open(name, attributes) {
            const element = localName(name);
            if (element === 'itemref') reading.push(attributes.idref ?? '');
            const isChapter = element === 'item' && CHAPTER_TYPES.has(attributes['media-type']);
            if (isChapter) linkOfId.set(attributes.id ?? '', fileOf(attributes.href ?? ''));
        },
    });
    return reading.flatMap((id) => linkOfId.get(id) ?? []);
}

function fileOf(href: string): string {
    const path = href.split('#')[0];
    try {
        return decodeURIComponent(path);
    } catch {
        return path;
    }
}

/** The page without its title, styles and scripts, which are no text of the book. */
function visibleHtmlOf(page: string): string {
    return ['head', 'style', 'script'].reduce(withoutElement, page);
}

/** Without its end the element reaches to the end of the page, as it does in a browser. */
function withoutElement(html: string, name: string): string {
    const opening = new RegExp(`<${name}\\b`, 'gi');
    const closing = new RegExp(`</${name}\\b[^>]*>`, 'gi');
    let kept = '';
    let position = 0;
    for (let start = opening.exec(html); start; start = opening.exec(html)) {
        kept += html.slice(position, start.index);
        closing.lastIndex = opening.lastIndex;
        if (!closing.test(html)) return kept;
        position = closing.lastIndex;
        opening.lastIndex = position;
    }
    return kept + html.slice(position);
}

function localName(name: string): string {
    return name.slice(name.indexOf(':') + 1);
}
