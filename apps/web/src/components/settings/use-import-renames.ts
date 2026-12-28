import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    blocksImport,
    proposedRename,
    renameStatuses,
    type RenameStatus,
    type SlugAnswer,
} from '@/lib/account/import-renames';
import type { ConflictResolution } from '@/lib/api/account-transfer.types';

const CHECK_AFTER_MS = 400;

async function askAbout(slug: string): Promise<SlugAnswer> {
    try {
        // Loaded only by the few people who import a Work under a new slug.
        const { checkWorkSlug } = await import('@/app/actions/dashboard');
        const result = await checkWorkSlug(slug);
        if ('error' in result) return { kind: 'unknown' };
        if (result.available) return { kind: 'free' };
        return { kind: 'taken', suggestion: result.suggestion };
    } catch {
        return { kind: 'unknown' };
    }
}

type SlugAnswers = ReadonlyMap<string, SlugAnswer>;

/** The same map when every slug was answered, so nothing is drawn again for it. */
function withoutUnknown(answers: SlugAnswers): SlugAnswers {
    const known = [...answers].filter(([, answer]) => answer.kind !== 'unknown');
    if (known.length === answers.size) return answers;
    return new Map(known);
}

function slugsToCheck(statuses: ReadonlyMap<string, RenameStatus>): string {
    const slugs: string[] = [];
    for (const status of statuses.values()) {
        if (status.kind === 'checking') slugs.push(status.slug);
    }
    return slugs.join(' ');
}

/** One Work that gets a new slug: what was typed, and whether it can be used. */
export interface ImportRename {
    name: string;
    status: RenameStatus;
}

/** The new names of the Works answered with "Import with new slug", checked while they are typed. */
export function useImportRenames(
    resolutions: ReadonlyMap<string, ConflictResolution>,
    createdAsIs: ReadonlySet<string>,
) {
    const [typed, setTyped] = useState<ReadonlyMap<string, string>>(new Map());
    const [answers, setAnswers] = useState<SlugAnswers>(new Map());
    const asked = useRef(new Set<string>());

    const names = useMemo(() => {
        const renamed = [...resolutions.values()].filter(({ strategy }) => strategy === 'rename');
        return new Map(renamed.map(({ slug }) => [slug, typed.get(slug) ?? proposedRename(slug)]));
    }, [resolutions, typed]);

    const statuses = useMemo(
        () => renameStatuses(names, createdAsIs, answers),
        [names, createdAsIs, answers],
    );

    const waiting = slugsToCheck(statuses);
    useEffect(() => {
        if (!waiting) return;
        const check = async (slug: string) => {
            if (asked.current.has(slug)) return;
            asked.current.add(slug);
            const answer = await askAbout(slug);
            if (answer.kind === 'unknown') asked.current.delete(slug);
            setAnswers((before) => new Map(before).set(slug, answer));
        };
        const timer = setTimeout(() => {
            for (const slug of waiting.split(' ')) void check(slug);
        }, CHECK_AFTER_MS);
        return () => clearTimeout(timer);
    }, [waiting]);

    const setName = useCallback((slug: string, name: string) => {
        setTyped((before) => new Map(before).set(slug, name));
        // A slug that could not be checked is asked about again once the person types.
        setAnswers(withoutUnknown);
    }, []);

    const renameOf = (slug: string): ImportRename | null => {
        const name = names.get(slug);
        const status = statuses.get(slug);
        if (name === undefined || !status) return null;
        return { name, status };
    };

    const blocking = [...statuses.values()].filter(blocksImport);
    return {
        names,
        renameOf,
        setName,
        isBlocked: blocking.length > 0,
        /** A name has to be changed; a name that is still being checked does not count. */
        needsOtherName: blocking.some(({ kind }) => kind !== 'checking'),
    };
}
