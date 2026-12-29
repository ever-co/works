import { NextRequest, NextResponse } from 'next/server';
import { readItemFileSettings } from '@/lib/api/item-file-settings';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Proxies the export-items feature-flag probe used by the web UI to hide
 * the Export button when the directory has not opted in. Always returns
 * a `{ export_enabled }` JSON shape: `false` when the export is off, and
 * `false` with `unavailable: true` when nobody could tell.
 */
export async function GET(_request: NextRequest, { params }: RouteContext) {
    const { id } = await params;
    const settings = await readItemFileSettings(id, 'export-items');

    return NextResponse.json({
        export_enabled: !!settings.export_enabled,
        unavailable: settings.unavailable,
    });
}
