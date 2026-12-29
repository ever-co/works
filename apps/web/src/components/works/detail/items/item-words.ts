'use client';

import { useTranslations } from 'next-intl';
import { getWorkCapabilities, type WorkCapabilities } from '@ever-works/contracts';

/** What the items of a Work are called: posts in a blog, products in a store. */
export type ItemsName = WorkCapabilities['items']['labelKey'];

const SITE_LINK_EXAMPLES = {
    posts: 'https://example.com/my-post',
    pages: 'https://example.com/page',
    articles: 'https://example.com/page',
};

export function itemsNameOf(kind?: string | null): ItemsName {
    return getWorkCapabilities(kind).items.labelKey;
}

/** The words of the page that lists the items of a Work. */
export function useItemWords(name: ItemsName) {
    const t = useTranslations('dashboard.workDetail.items');
    const tName = useTranslations('dashboard.workDetail.tabs');
    const tKind = useTranslations('dashboard.workDetail.items.byKind');

    if (name === 'items') {
        return {
            heading: t('title'),
            listTab: t('tabs.browseItems'),
            subtitle: t('subtitle'),
            search: t('searchPlaceholder'),
            showing: (counts: { current: number; total: number }) => t('showing', counts),
            noMatch: t('noMatch'),
            emptyTitle: t('noItemsTitle'),
            emptyDescription: t('noItemsDescription'),
            generate: t('generateItems'),
        };
    }
    return {
        heading: tName(name),
        listTab: tName(name),
        subtitle: tKind('subtitle'),
        search: tKind(`${name}.search`),
        showing: (counts: { current: number; total: number }) => tKind('showing', counts),
        noMatch: tKind('noMatch'),
        emptyTitle: tKind(`${name}.emptyTitle`),
        emptyDescription: tKind('emptyDescription'),
        generate: tKind('generate'),
    };
}

/** The words for adding one item. */
export function useAddItemWords(name: ItemsName) {
    const t = useTranslations('dashboard.workDetail.items.addModal');
    const tEntry = useTranslations('dashboard.workDetail.items.addEntry');

    if (name === 'items') {
        return { title: t('title'), submit: t('addItem') };
    }
    return { title: tEntry(`${name}.title`), submit: tEntry(`${name}.submit`) };
}

type ItemFieldWords = {
    name: string;
    namePlaceholder: string;
    description: string;
    descriptionPlaceholder: string;
    link: string;
    linkHelp: string;
    linkExample: string;
    /** Left out when the usual help of the text field fits. */
    bodyHelp?: string;
};

/** The labels, placeholders and help of the fields that hold the texts and the link of an item. */
export function useItemFieldWords(name: ItemsName): ItemFieldWords {
    const t = useTranslations('dashboard.workDetail.items.addModal');
    const tEntry = useTranslations('dashboard.workDetail.items.addEntry');
    const outsideWords = {
        name: t('name'),
        namePlaceholder: t('namePlaceholder'),
        description: t('description'),
        descriptionPlaceholder: t('descriptionPlaceholder'),
        link: `${t('sourceUrl')} *`,
        linkHelp: t('sourceUrlHelp'),
        linkExample: 'https://example.com/page',
    };

    if (name === 'items') {
        return outsideWords;
    }
    if (name === 'products') {
        return {
            ...outsideWords,
            namePlaceholder: tEntry('products.titlePlaceholder'),
            linkExample: t('sourceUrlPlaceholder'),
        };
    }
    return {
        name: tEntry('titleLabel'),
        namePlaceholder: tEntry(`${name}.titlePlaceholder`),
        description: tEntry('shortDescription'),
        descriptionPlaceholder: tEntry('shortDescriptionPlaceholder'),
        link: tEntry('link'),
        linkHelp: tEntry('linkHelp'),
        linkExample: SITE_LINK_EXAMPLES[name],
        bodyHelp: tEntry('bodyHelp'),
    };
}
