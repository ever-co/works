const ARROWS = { forward: '→', back: '←' } as const;

/** An arrow in a line of text. It turns around on a page that is read from right to left. */
export function TextArrow({ to = 'forward' }: { to?: keyof typeof ARROWS }) {
    return <span className="inline-block rtl:-scale-x-100">{ARROWS[to]}</span>;
}
