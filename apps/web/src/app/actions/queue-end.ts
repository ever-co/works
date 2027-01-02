'use server';

/**
 * Does nothing. Server Actions run one after the other, so its answer tells the browser that every
 * action called before it is done.
 */
export async function reachQueueEnd(): Promise<void> {}
