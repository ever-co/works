import { ENGLISH_SCREEN_NAMES } from './english-screen-names';

type NamesByScreen = Readonly<Record<string, readonly string[]>>;

/**
 * What the menu called a page before each language settled on one word for it, by locale and
 * screen id. People keep typing the name they learned, so the palette finds the page by it.
 */
export const FORMER_SCREEN_NAMES: Readonly<Record<string, NamesByScreen>> = {
    ar: {
        works: ['الأعمال'],
        'settings.workAgent': ['وكيل العمل'],
    },
    bg: {
        works: ['Работи'],
        plugins: ['Добавки'],
        'settings.workAgent': ['Работен агент'],
        'work.generator': ['Изпълнител'],
    },
    de: {
        works: ['Werke'],
        'settings.workAgent': ['Arbeits-Agent'],
        'work.deploy': ['Bereitstellen'],
        'work.items': ['Elemente'],
    },
    es: {
        works: ['Trabajos'],
        'settings.workAgent': ['Agente de trabajo'],
        'work.deploy': ['Implementar'],
    },
    fr: {
        works: ['Travaux'],
        'settings.workAgent': ['Agent de Travail'],
        'work.plugins': ['Extensions'],
    },
    he: {
        works: ['עבודות'],
        'settings.workAgent': ['סוכן עבודה'],
    },
    hi: {
        works: ['कार्यज़'],
        tasks: ['कार्य'],
        'work.tasks': ['कार्य'],
        'work.deploy': ['तैनाती'],
    },
    id: {
        works: ['Karya'],
        'work.deploy': ['Penerapan'],
    },
    it: {
        works: ['Lavori'],
        'work.tasks': ['Attività'],
    },
    ja: {
        works: ['ワーク'],
        'work.kb': ['メモリ'],
    },
    ko: {
        works: ['워크'],
        skills: ['기술'],
        'work.kb': ['메모리'],
    },
    nl: {
        works: ['Werken'],
    },
    pl: {
        works: ['Prace'],
        'work.generator': ['Wykonawca'],
    },
    pt: {
        works: ['Trabalhos'],
        plugins: ['Plug-ins'],
        'work.deploy': ['Implantar'],
        'work.generator': ['Executor'],
    },
    ru: {
        works: ['Работы'],
        'work.generator': ['Исполнитель'],
    },
    th: {
        works: ['งาน'],
        'work.deploy': ['เผยแพร่'],
        'work.kb': ['หน่วยความจำ'],
        'work.plugins': ['ส่วนเสริม'],
    },
    tr: {
        works: ['İşler'],
        'settings.agentPlugins': ['Aracı eklentileri'],
    },
    uk: {
        works: ['Роботи'],
        'work.generator': ['Виконавець'],
    },
    vi: {
        works: ['Công việc'],
        'settings.agentPlugins': ['Plugin tác nhân'],
        'work.kb': ['Bộ nhớ'],
        'work.tasks': ['Nhiệm vụ'],
    },
    zh: {
        works: ['作品'],
        agents: ['代理'],
        'settings.agentPlugins': ['代理插件'],
        'work.kb': ['记忆'],
    },
};

/**
 * What a person may type for a screen besides its name in `locale`: its former names there and its
 * English one, as the comma-separated list the matcher reads.
 */
export function otherScreenNames(locale: string, screenId: string): string {
    const former = FORMER_SCREEN_NAMES[locale]?.[screenId] ?? [];
    const english = ENGLISH_SCREEN_NAMES[screenId];
    const names = english ? [...former, english] : former;
    return names.join(',');
}
