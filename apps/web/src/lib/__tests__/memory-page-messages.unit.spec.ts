import { describeAreaStrings } from './area-strings';

/**
 * The Memory page (`dashboard.memoryPage`): the facts agents remember, the files, the document
 * library with its shared folders, and the archive. Most of these texts were English or missing in
 * the translated bundles.
 */
describeAreaStrings({
    name: 'Memory page',
    root: 'dashboard.memoryPage',
    sameInEveryLocale: [
        'facts.bodyCounter',
        'files.provenanceWork',
        'filters.work',
        'library.filterWork',
        'title',
    ],
    sameAsEnglishIn: {
        'agentMemory.open': ['nl'],
        'facts.originImport': ['de', 'pl'],
        'files.agentBadge': ['de', 'fr', 'nl', 'pl', 'vi'],
        'files.columnActions': ['fr'],
        'files.columnName': ['de'],
        'files.provenanceAgent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'files.provenanceChat': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pt'],
        'files.provenanceIdea': ['es', 'it'],
        'files.provenanceMission': ['de', 'fr'],
        'files.provenanceTask': ['it', 'vi'],
        'files.scopeAgents': ['fr'],
        'files.scopeGlobal': ['de', 'id'],
        'files.syncBranchPlaceholder': ['de'],
        'filters.source': ['fr'],
        'filters.status': ['de', 'id', 'nl', 'pl'],
        'filters.type': ['fr', 'nl'],
        'rail.meetings': ['de'],
        'rail.uploads': ['de', 'nl'],
        'schedule.cadences.weekly': ['nl'],
        'schedule.mode': ['fr', 'id'],
        'filters.mission': ['de', 'fr'],
        'filters.team': ['de', 'it', 'nl'],
        'companyDocument.typeLabel': ['fr', 'nl'],
        'companyDocument.textLabel': ['de'],
    },
    notRendered: [
        'source.workKb',
        'source.orgKb',
        'source.user',
        'source.agent',
        'source.imported',
        'source.seeded',
    ],
});
