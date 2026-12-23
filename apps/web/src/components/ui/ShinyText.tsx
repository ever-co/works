'use client';

/**
 * Letter-by-letter shiny wave animation.
 *
 * Each character transitions:  muted → bright → muted  in a staggered loop.
 * Uses a single CSS @keyframes rule (injected in globals.css) so the browser
 * handles everything on the compositor — zero JS timers after mount.
 */

interface ShinyTextProps {
    /** The text to animate */
    text: string;
    /** Base delay between each letter in seconds (default 0.06) */
    stagger?: number;
    /** Total animation cycle duration in seconds (default 1.8) */
    duration?: number;
    /** Extra className on the wrapper <span> */
    className?: string;
}

/**
 * Letters that join or stack (Arabic, Hebrew, Devanagari, Thai...) cannot sit in
 * one box each: they lose their shapes, and right-to-left text runs backwards
 * ("27" reads "72"). Characters outside the basic plane would be cut in half.
 */
const NOT_SPLITTABLE =
    /[\u0300-\u036F\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0EFF\u1000-\u109F\u200C-\u200D\uFB1D-\uFDFF\uFE70-\uFEFF\uD800-\uDFFF]/;

function shinesLetterByLetter(text: string): boolean {
    return !NOT_SPLITTABLE.test(text);
}

export function ShinyText({ text, stagger = 0.06, duration = 1.8, className }: ShinyTextProps) {
    if (!shinesLetterByLetter(text)) {
        return (
            <span className={className}>
                <span className="shiny-letter" style={{ animationDuration: `${duration}s` }}>
                    {text}
                </span>
            </span>
        );
    }
    return (
        <span dir="ltr" className={className} aria-label={text}>
            {text.split('').map((char, i) => (
                <span
                    key={i}
                    className="shiny-letter"
                    style={{
                        animationDelay: `${i * stagger}s`,
                        animationDuration: `${duration}s`,
                    }}
                    aria-hidden
                >
                    {char === ' ' ? '\u00A0' : char}
                </span>
            ))}
        </span>
    );
}
