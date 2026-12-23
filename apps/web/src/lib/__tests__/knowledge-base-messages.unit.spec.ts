import { describeAreaStrings } from './area-strings';

/**
 * A Work's knowledge base (`dashboard.workDetail.kb`) read English in every translated locale:
 * the document tree and workbench, the editor and its lock, uploads and classification, the
 * file viewers, search, links, mentions, citations, history, the side panel, the review queue,
 * facets, memory health and "Ask why". Every leaf must exist in each bundle with its own text,
 * keep the English placeholders and format.
 */
describeAreaStrings({
    name: 'knowledge base',
    root: 'dashboard.workDetail.kb',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'addDoc.tagsLabel': ['de', 'nl'],
        'classes.brand': ['it'],
        'classes.personas': ['de', 'es', 'fr', 'it', 'pt'],
        'classes.seo': [
            'bg',
            'de',
            'es',
            'fr',
            'he',
            'hi',
            'id',
            'it',
            'ja',
            'ko',
            'nl',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
            'zh',
        ],
        'classes.style': ['fr'],
        'classify.tagsLabel': ['de', 'nl'],
        'document.tagsLabel': ['de', 'nl'],
        'facets.badge.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'facets.typeLabel': ['fr', 'nl'],
        'mention.sections.agents': ['fr', 'nl'],
        'mention.sections.docs': ['fr'],
        'panes.editor.title': ['de', 'es', 'id', 'it', 'pt'],
        'panes.tree.title': ['fr'],
        'sidePanel.sections.description': ['fr'],
        'sidePanel.sections.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'sidePanel.sections.tags': ['de', 'nl'],
        'sidePanel.sources.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'sidePanel.tokenCount': ['es', 'nl', 'pt'],
        'workbench.mention.label.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'workbench.metadata.description': ['fr'],
        'workbench.metadata.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'workbench.metadata.tags.label': ['de', 'nl'],
        'workbench.metadata.title': ['id', 'nl'],
        'workbench.search.filter.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'workbench.search.filter.tags': ['de', 'nl'],
        'workbench.upload.modal.description': ['fr'],
        'workbench.upload.modal.tags': ['de', 'nl'],
    },
    leafCount: 374,
    /** Placeholders that select a plural form. */
    numericValues: { count: 3 },
});
