import type { Messages, useTranslations } from 'next-intl';

type CanvasMessages = Messages['dashboard']['aiChat']['canvas'];

export type CanvasTranslator = ReturnType<typeof useTranslations<'dashboard.aiChat.canvas'>>;

/** What a card says when it has nothing it can show. */
export type CanvasNotice =
    | `empty.${keyof CanvasMessages['empty']}`
    | 'question.unreadable'
    | 'answer.unreadable'
    | 'unreadable';
