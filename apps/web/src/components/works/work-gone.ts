const WORK_GONE = 'works:gone';

/** Tells lists on this page that the person has just left or deleted a Work, once the server did it. */
export function announceWorkGone(workId: string): void {
    window.dispatchEvent(new CustomEvent(WORK_GONE, { detail: workId }));
}

export function onWorkGone(listener: (workId: string) => void): () => void {
    const hear = (event: Event) => listener((event as CustomEvent<string>).detail);
    window.addEventListener(WORK_GONE, hear);
    return () => window.removeEventListener(WORK_GONE, hear);
}
