import {
    compareRights,
    hashRights,
    readDocument,
    resolveDocument,
    rightsOf,
    type AppDocument,
    type Right,
} from '@ever-works/contracts/app-spec';
import { usage } from './output';

function fields({ kind, name, values }: Right) {
    return { kind, name: name ?? null, values: values ?? null };
}

/** A local authoring request. Keep settings, descriptions and defaults out of the report. */
export async function reviewDocuments(app: AppDocument, previous?: AppDocument) {
    if (app.spec.appSpecVersion !== 2 || (previous && previous.spec.appSpecVersion !== 2))
        usage('Use version 2 documents to review permissions.');
    if (previous && previous.name !== app.name) usage('Compare documents for the same App.');
    const place = { target: 'local', environment: 'development' };
    const before = previous && rightsOf(previous, place);
    const wanted = rightsOf(app, place);
    const lines = compareRights(before, wanted);
    const resolved = readDocument(resolveDocument(app, place).document);
    if (!resolved) usage('Check the local development settings.');
    const { spec } = resolved;
    return {
        source: 'documents',
        ...place,
        name: app.name,
        previousRightsHash: before ? await hashRights(before) : null,
        rightsHash: await hashRights(wanted),
        expandedRights: lines.some(({ change }) => change === 'added' || change === 'wider'),
        rights: lines.map(({ change, right, before = [] }) => ({
            change,
            right: fields(right),
            before: before.map(fields),
        })),
        needs: (spec.needs ?? []).map(({ name, type }) => ({ name, type })),
        roles: (spec.access?.roles ?? []).map(({ name }) => name),
        schedules: (spec.cron ?? []).map(({ name }) => name),
    };
}

export function describeRequest(report: Awaited<ReturnType<typeof reviewDocuments>>): string {
    return [
        'Requested rights for ' + JSON.stringify(report.name) + ' on local in development',
        report.previousRightsHash
            ? 'Previous request  ' + report.previousRightsHash
            : 'Compared with default access.',
        ...report.rights.map(({ change, right }) => '  ' + change + '  ' + JSON.stringify(right)),
        ...(['roles', 'needs', 'schedules'] as const)
            .filter((key) => report[key].length)
            .map((key) => '  ' + key + '  ' + JSON.stringify(report[key])),
        'Rights hash  ' + report.rightsHash,
        'Document comparison only. No rights were granted.',
    ].join('\n');
}
