'use client';

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useWorkspaceScope } from '@/lib/hooks/use-workspace-scope';
import { knowledgeLibraryClient } from './library-client';

/**
 * Whether anything in the organization's library is unread for the person,
 * for the dot on the Library entry. While the library is open it reports its
 * own answer through the setter; otherwise this asks once, after the page is
 * up. A failed read shows no dot: the entry works the same without it.
 */
export function useLibraryUnread(
    initialHasUnread: boolean,
    isLibraryOpen: boolean,
): [boolean, Dispatch<SetStateAction<boolean>>] {
    const workspace = useWorkspaceScope();
    const inOrganization = workspace?.kind === 'organization';
    const [hasUnread, setHasUnread] = useState(initialHasUnread);

    useEffect(() => {
        if (!inOrganization || isLibraryOpen) return;
        const controller = new AbortController();
        const read = async () => {
            try {
                const tree = await knowledgeLibraryClient.tree(controller.signal);
                if (!controller.signal.aborted) setHasUnread(tree.hasUnread);
            } catch {
                // No dot rather than a message about a dot.
            }
        };
        void read();
        return () => controller.abort();
    }, [inOrganization, isLibraryOpen]);

    return [inOrganization && hasUnread, setHasUnread];
}
