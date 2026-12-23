import { BrowserTimezoneCookie } from '@/components/home/BrowserTimezoneCookie';

/**
 * The same as on the sign-in pages: a person who starts without an account comes from here to
 * Home, which needs the browser's time zone for the first times it shows.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <>
            <BrowserTimezoneCookie />
            {children}
        </>
    );
}
