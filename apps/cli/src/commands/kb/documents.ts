import chalk from 'chalk';
import ora from 'ora';
import type { KbDocumentBodyDto } from '@ever-works/contracts';
import { getHttpClient } from '../../services/http-client';
import { CommandRefusal, type Print } from '../../utils/script-command';

/**
 * The address of one document, by its id or its path. The slashes of a path are escaped too: the
 * API takes the whole path as one part of the address and does not find it otherwise.
 */
export function documentAddress(workId: string, idOrPath: string): string {
    return `/works/${encodeURIComponent(workId)}/kb/documents/${encodeURIComponent(idOrPath)}`;
}

function isNotFound(error: unknown): boolean {
    const { response } = error as { response?: { status?: number } };
    return response?.status === 404;
}

/** The document at this id or path, or null when the Work has none there. */
export async function findDocument(
    workId: string,
    idOrPath: string,
): Promise<KbDocumentBodyDto | null> {
    const address = documentAddress(workId, idOrPath);
    try {
        const { data } = await getHttpClient().get<KbDocumentBodyDto>(address);
        return data;
    } catch (error) {
        if (isNotFound(error)) {
            return null;
        }
        throw error;
    }
}

export async function loadDocument(workId: string, idOrPath: string): Promise<KbDocumentBodyDto> {
    const document = await findDocument(workId, idOrPath);
    if (!document) {
        throw new CommandRefusal(
            'not_found',
            `This Work has no document "${idOrPath}". "works kb list" shows the path of each one.`,
        );
    }
    return document;
}

/** The request that saves a document, behind a spinner, which writes to standard error. */
export async function saveDocument(
    request: () => Promise<{ data: KbDocumentBodyDto }>,
): Promise<KbDocumentBodyDto> {
    const spinner = ora('Saving the document...').start();
    try {
        const { data } = await request();
        spinner.succeed('Document saved');
        return data;
    } catch (error) {
        spinner.fail('Failed to save the document');
        throw error;
    }
}

export function printDocument(document: KbDocumentBodyDto, print: Print): void {
    print('');
    print(chalk.gray('ID:    '), document.id);
    print(chalk.gray('Path:  '), document.path);
    print(chalk.gray('Title: '), document.title);
    print(chalk.gray('Class: '), document.class);
    print(chalk.gray('Status:'), document.status);
    if (document.reviewState === 'proposed') {
        print(
            chalk.yellow(
                '\n⚠ The document waits for a review. Agents use it once somebody accepts it in the app.',
            ),
        );
    }
}
