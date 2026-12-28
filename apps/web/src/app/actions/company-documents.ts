'use server';

import { revalidatePath } from 'next/cache';
import { kbAPI } from '@/lib/api/kb';
import { ROUTES } from '@/lib/constants';
import { slugFromName } from '@/lib/works/work-slug.shared';
import type {
    KbDocumentBodyDto,
    KbDocumentClass,
    UpdateKbDocumentInput,
} from '@ever-works/contracts';
import { companyDocumentProblem, type CompanyDocumentProblem } from './company-document-problem';

export type CompanyDocumentResult =
    | { ok: true; document: KbDocumentBodyDto }
    | {
          ok: false;
          problem: CompanyDocumentProblem;
          /** With `conflict`: the document as it is now, so the person can compare and choose. */
          current?: KbDocumentBodyDto;
      };

const SLUG_MAX_LENGTH = 96;

/** Starts a company document as a draft: no Work reads it before somebody publishes it. */
export async function createCompanyDocumentAction(args: {
    organizationId: string;
    class: KbDocumentClass;
    title: string;
    description: string;
}): Promise<CompanyDocumentResult> {
    const title = args.title.trim();
    if (!title) return { ok: false, problem: 'errorInvalid' };
    try {
        const slug = slugFromName(title, 'document', SLUG_MAX_LENGTH);
        const document = await kbAPI.createOrganizationDocument(args.organizationId, {
            path: `${args.class}/${slug}.md`,
            title,
            class: args.class,
            body: '',
            description: args.description.trim() || null,
            status: 'draft',
        });
        revalidatePath(ROUTES.DASHBOARD_MEMORY);
        return { ok: true, document };
    } catch (error) {
        console.error('[company-document] create failed:', error);
        return { ok: false, problem: companyDocumentProblem(error) };
    }
}

/**
 * Saves the changed fields and, with `status`, publishes, archives or restores
 * in the same request. `baseContentHash` is the text the edit was made on.
 */
export async function saveCompanyDocumentAction(args: {
    organizationId: string;
    docId: string;
    changes: UpdateKbDocumentInput;
    baseContentHash?: string;
}): Promise<CompanyDocumentResult> {
    const { organizationId, docId, changes, baseContentHash } = args;
    try {
        const document = await kbAPI.updateOrganizationDocument(organizationId, docId, changes, {
            baseContentHash,
        });
        revalidatePath(ROUTES.DASHBOARD_MEMORY);
        revalidatePath(ROUTES.DASHBOARD_MEMORY_DOCUMENT(docId));
        return { ok: true, document };
    } catch (error) {
        console.error('[company-document] save failed:', error);
        const problem = companyDocumentProblem(error);
        if (problem !== 'conflict') return { ok: false, problem };
        const current = await kbAPI
            .getOrganizationDocument(organizationId, docId)
            .catch(() => undefined);
        return { ok: false, problem, current };
    }
}

export async function deleteCompanyDocumentAction(args: {
    organizationId: string;
    docId: string;
}): Promise<{ ok: true } | { ok: false; problem: CompanyDocumentProblem }> {
    try {
        await kbAPI.deleteOrganizationDocument(args.organizationId, args.docId);
        revalidatePath(ROUTES.DASHBOARD_MEMORY);
        return { ok: true };
    } catch (error) {
        console.error('[company-document] delete failed:', error);
        return { ok: false, problem: companyDocumentProblem(error) };
    }
}
