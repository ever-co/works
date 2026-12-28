import type { KbDocumentDto } from '@ever-works/contracts';
import { ROUTES } from '@/lib/constants';
import { encodeAddressPath } from '@/lib/utils/address-part';

/** Where a document opens: a Work's in its workbench, a company document on its own page. */
export function libraryDocumentHref(
    document: Pick<KbDocumentDto, 'id' | 'workId' | 'path'>,
): string {
    if (!document.workId) return ROUTES.DASHBOARD_MEMORY_DOCUMENT(document.id);
    return `${ROUTES.DASHBOARD_WORK_KB(document.workId)}/${encodeAddressPath(document.path)}`;
}
