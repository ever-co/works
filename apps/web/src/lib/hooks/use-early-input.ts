'use client';

import { useRef, type RefObject } from 'react';
import { useIsomorphicLayoutEffect, useLatestRef } from './use-latest-ref';

type TextOfField = (name: string) => string;

/**
 * Hands over what is in the fields of a form at the moment React takes the page over. React leaves
 * a text that was typed or filled in before that on the screen, tells nobody about it, and takes it
 * away at the next change.
 */
export function useEarlyInput(
    takeOver: (textOf: TextOfField) => void,
): RefObject<HTMLFormElement | null> {
    const formRef = useRef<HTMLFormElement>(null);
    const latestTakeOver = useLatestRef(takeOver);

    useIsomorphicLayoutEffect(() => {
        if (!formRef.current) return;
        const fields = new FormData(formRef.current);
        latestTakeOver.current((name) => String(fields.get(name) ?? ''));
    }, [latestTakeOver]);

    return formRef;
}

/**
 * The same for one text box that starts empty and stands outside a form. A box that starts with a
 * text is out of reach: React writes that text over whatever was typed before.
 */
export function useEarlyText(
    boxRef: RefObject<HTMLTextAreaElement | null>,
    text: string,
    takeOver: (typedEarly: string) => void,
): void {
    const latest = useLatestRef({ text, takeOver });

    useIsomorphicLayoutEffect(() => {
        const typedEarly = boxRef.current?.value;
        if (!typedEarly || latest.current.text) return;
        latest.current.takeOver(typedEarly);
    }, [boxRef, latest]);
}
