import { NextRequest, NextResponse } from 'next/server';
import { readItemFileSettings } from '@/lib/api/item-file-settings';

type RouteContext = { params: Promise<{ id: string }> };

const DEFAULT_MAX_ROWS = 500;

/**
 * Proxies the import-items feature-flag probe used by the import button and
 * the wizard to decide whether to render and what the per-directory max-rows
 * cap is. Always returns that shape: `import_enabled: false` when the import
 * is off, and the same with `unavailable: true` when nobody could tell.
 */
export async function GET(_request: NextRequest, { params }: RouteContext) {
    const { id } = await params;
    const settings = await readItemFileSettings(id, 'import-items');

    return NextResponse.json({
        import_enabled: !!settings.import_enabled,
        import_max_rows: settings.import_max_rows ?? DEFAULT_MAX_ROWS,
        unavailable: settings.unavailable,
    });
}
