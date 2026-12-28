'use client';

import { useEffect, useRef } from 'react';

/**
 * For a message above the fields of a form whose button stands below them: on a phone it would
 * appear out of sight. The box that shows the message takes the ref and a scroll margin.
 */
export function useMessageInView<Box extends HTMLElement>(message: unknown) {
    const boxRef = useRef<Box>(null);

    useEffect(() => {
        if (message) boxRef.current?.scrollIntoView?.({ block: 'nearest' });
    }, [message]);

    return boxRef;
}
