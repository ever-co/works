'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getWorkCapabilities } from '@ever-works/contracts';
import { browserApiFetch } from '@/lib/api/browser-api';
import type { WebsiteTemplateOption } from '@/lib/api/work';
import type { WorkBlueprintEntry } from '@/lib/api/work-templates';
import {
    templateChoicesForKind,
    type PickerOption,
} from '@/components/works/shared/work-template-picker-options';

interface TemplateCatalog {
    customTemplates: WebsiteTemplateOption[];
    blueprints: WorkBlueprintEntry[];
}

export type WorkTemplateChoices =
    | { status: 'none' }
    | { status: 'loading' }
    | { status: 'failed'; retry: () => void }
    | { status: 'ready'; options: PickerOption[] };

async function fetchJson(path: string, signal: AbortSignal): Promise<unknown> {
    const response = await browserApiFetch(path, { signal });
    if (!response.ok) {
        throw new Error(`${path} answered ${response.status}`);
    }
    return response.json();
}

function websiteTemplatesOf(body: unknown): WebsiteTemplateOption[] {
    const templates = (body as { templates?: unknown } | null)?.templates;
    if (!Array.isArray(templates)) {
        throw new Error('The website templates answer holds no list');
    }
    return templates as WebsiteTemplateOption[];
}

function blueprintsOf(body: unknown): WorkBlueprintEntry[] {
    if (!Array.isArray(body)) {
        return [];
    }
    return body as WorkBlueprintEntry[];
}

async function fetchTemplateCatalog(signal: AbortSignal): Promise<TemplateCatalog> {
    // Without the blueprints the person's own templates are still a full choice.
    const [templates, blueprints] = await Promise.all([
        fetchJson('/api/works/website-templates', signal),
        fetchJson('/api/work-templates', signal).catch(() => []),
    ]);
    return {
        customTemplates: websiteTemplatesOf(templates),
        blueprints: blueprintsOf(blueprints),
    };
}

/** A Work of this kind has a website, so it is built from a template. */
export function kindTakesTemplate(workKind: string | undefined): workKind is string {
    if (!workKind) {
        return false;
    }
    return getWorkCapabilities(workKind).repos.website && workKind !== 'app';
}

/**
 * The templates for the kind chosen on `/new`. The catalog is read once, the
 * first time a kind that takes a template is chosen: someone who starts a
 * Mission or a Task never waits for it.
 */
export function useWorkTemplateChoices(workKind: string | undefined): WorkTemplateChoices {
    const [catalog, setCatalog] = useState<TemplateCatalog | null>(null);
    const [failed, setFailed] = useState(false);
    const takesTemplate = kindTakesTemplate(workKind);
    const mustLoad = takesTemplate && catalog === null && !failed;

    useEffect(() => {
        if (!mustLoad) {
            return;
        }
        const controller = new AbortController();
        fetchTemplateCatalog(controller.signal).then(
            (loaded) => {
                if (!controller.signal.aborted) {
                    setCatalog(loaded);
                }
            },
            () => {
                if (!controller.signal.aborted) {
                    setFailed(true);
                }
            },
        );
        return () => controller.abort();
    }, [mustLoad]);

    const retry = useCallback(() => setFailed(false), []);

    return useMemo<WorkTemplateChoices>(() => {
        if (!kindTakesTemplate(workKind)) {
            return { status: 'none' };
        }
        if (failed) {
            return { status: 'failed', retry };
        }
        if (catalog === null) {
            return { status: 'loading' };
        }
        const options = templateChoicesForKind({ ...catalog, workKind });
        if (options.length === 0) {
            return { status: 'none' };
        }
        return { status: 'ready', options };
    }, [workKind, failed, retry, catalog]);
}
