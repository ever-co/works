'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { KB_EXPORT_MAX_BYTES, KB_EXPORT_SYNC_MAX_DOCS } from '@ever-works/contracts';
import {
    downloadErrorKey,
    knowledgeLibraryClient,
    type LibraryArchiveRequest,
} from './library-client';

const MAX_MEGABYTES = KB_EXPORT_MAX_BYTES / (1024 * 1024);

export interface LibraryDownload {
    downloadDocuments: (documentIds: string[]) => Promise<void>;
    downloadFolder: (folderId: string) => Promise<void>;
    isDownloading: boolean;
    /** The folder whose archive is being prepared. */
    downloadingFolderId: string | null;
}

/**
 * Downloading several documents, or a folder, as one `.zip`. One download runs
 * at a time. The browser shows a finished one; a message appears only when a
 * document is missing from it, or when there is no file at all.
 */
export function useLibraryDownload(): LibraryDownload {
    const t = useTranslations('dashboard.memoryPage.library');
    const [running, setRunning] = useState<LibraryArchiveRequest | null>(null);

    const download = useCallback(
        async (request: LibraryArchiveRequest) => {
            setRunning(request);
            try {
                const { missingCount } = await knowledgeLibraryClient.exportArchive(request);
                if (missingCount > 0) {
                    toast.warning(t('downloadMissing', { count: missingCount }));
                }
            } catch (error) {
                const limits = { max: KB_EXPORT_SYNC_MAX_DOCS, megabytes: MAX_MEGABYTES };
                toast.error(t(downloadErrorKey(error), limits));
            } finally {
                setRunning(null);
            }
        },
        [t],
    );

    const downloadDocuments = useCallback(
        (documentIds: string[]) => download({ documentIds }),
        [download],
    );
    const downloadFolder = useCallback((folderId: string) => download({ folderId }), [download]);

    return {
        downloadDocuments,
        downloadFolder,
        isDownloading: running !== null,
        downloadingFolderId: running?.folderId ?? null,
    };
}
