/** The value of `work`, or `late` when it takes longer. A late failure is swallowed, nobody waits for it. */
export async function settleWithin<T, L>(work: Promise<T>, ms: number, late: L): Promise<T | L> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<L>((resolve) => {
        timer = setTimeout(() => resolve(late), ms);
    });
    work.catch(() => undefined);
    try {
        return await Promise.race([work, deadline]);
    } finally {
        clearTimeout(timer);
    }
}
