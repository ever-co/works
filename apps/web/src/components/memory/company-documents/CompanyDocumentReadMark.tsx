'use client';

import { useRef } from 'react';
import { knowledgeLibraryClient } from '@/components/knowledge/library-client';
import { noteReaderStateChange } from '@/components/knowledge/reader-state-signal';
import { useReadDwell } from '@/components/knowledge/use-read-dwell';

interface CompanyDocumentReadMarkProps {
    documentId: string;
    /** The version on screen. */
    revision: number;
    /** The newest version the person has read, 0 for none. */
    readRevision: number;
}

/**
 * Marks a company document as read after two seconds on its page, as the
 * page of a Work document does. Draws nothing.
 */
export function CompanyDocumentReadMark({
    documentId,
    revision,
    readRevision,
}: CompanyDocumentReadMarkProps) {
    const wholePage = useRef<HTMLElement | null>(null);
    const isRead = readRevision >= revision;

    const markSeen = async () => {
        try {
            await knowledgeLibraryClient.markRead(documentId, revision);
            noteReaderStateChange();
        } catch {
            // Nobody asked for this mark. The next visit tries again.
        }
    };
    useReadDwell(wholePage, { documentId, revision, isRead }, () => void markSeen());

    return null;
}
