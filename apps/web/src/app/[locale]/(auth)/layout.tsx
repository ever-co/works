import { BrowserTimezoneCookie } from '@/components/home/BrowserTimezoneCookie';

/**
 * Remembers the browser's time zone before the first visit to Home. Without it that page shows
 * its times in UTC for a moment and then moves them to the person's own time.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <>
            <BrowserTimezoneCookie />
            {children}
        </>
    );
}
