'use client';

import {
    forwardRef,
    useEffect,
    useMemo,
    useState,
    type ComponentProps,
    type ComponentRef,
    type MouseEvent,
} from 'react';
import {
    buildWorkspaceHref,
    isWorkspaceExitPath,
    parseWorkspacePath,
    serializeWorkspaceScope,
} from '@/lib/workspace-scope';
import { openDocument } from '@/lib/leave-page';
import { cn } from '@/lib/utils/cn';
import { navigationBase } from './navigation-base';

type LinkProps = ComponentProps<typeof navigationBase.Link>;
type LinkHref = LinkProps['href'];

type ObjectHref = {
    pathname: string;
    [key: string]: unknown;
};

export type WorkspaceNavigableHref = string | ObjectHref;

/**
 * Keep ordinary in-app navigation in the Organization namespace visible in
 * the current tab. Explicit canonical destinations, auth/public exits,
 * external URLs, fragments, and query-only changes retain their exact href.
 */
export function withWorkspaceHref<T extends WorkspaceNavigableHref>(
    href: T,
    currentPathname: string,
): T {
    let pathname: string;
    if (typeof href === 'string') {
        pathname = href;
    } else {
        pathname = href.pathname;
    }

    if (
        !pathname.startsWith('/') ||
        pathname.startsWith('//') ||
        pathname === '/org' ||
        pathname.startsWith('/org/') ||
        isWorkspaceExitPath(pathname)
    ) {
        return href;
    }

    let currentScope;
    try {
        currentScope = parseWorkspacePath(currentPathname);
    } catch {
        return href;
    }
    if (currentScope.kind !== 'organization') return href;

    const scopedPathname = buildWorkspaceHref(currentScope, pathname);
    return (
        typeof href === 'string'
            ? scopedPathname
            : { ...(href as ObjectHref), pathname: scopedPathname }
    ) as T;
}

function leadsIntoAnotherOrganization(href: LinkHref, currentPathname: string): href is string {
    const namesOrganization = typeof href === 'string' && href.startsWith('/org/');
    if (!namesOrganization) return false;
    try {
        const target = serializeWorkspaceScope(parseWorkspacePath(href));
        return target !== serializeWorkspaceScope(parseWorkspacePath(currentPathname));
    } catch {
        return false;
    }
}

const ROUTER_PROPS = new Set(['locale', 'onNavigate', 'prefetch', 'replace', 'scroll', 'shallow']);

function anchorProps(props: Omit<LinkProps, 'href'>): ComponentProps<'a'> {
    const own = Object.entries(props).filter(([name]) => !ROUTER_PROPS.has(name));
    return Object.fromEntries(own);
}

function opensInThisTab(event: MouseEvent<HTMLAnchorElement>): boolean {
    const withModifier = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    const target = event.currentTarget.target;
    const inThisTab = target === '' || target === '_self';
    return inThisTab && !withModifier;
}

type AnchorProps = Omit<ComponentProps<'a'>, 'ref'> & { href: string };

/** Loads a new document after the saves of this page, and shows at once that it is on its way. */
const NewDocumentLink = forwardRef<HTMLAnchorElement, AnchorProps>(function NewDocumentLink(
    { href, onClick, className, ...props },
    ref,
) {
    const [isLeaving, setIsLeaving] = useState(false);

    // A page the browser brings back from its cache is not on its way any more.
    useEffect(() => {
        const onPageShow = (event: PageTransitionEvent) => {
            if (event.persisted) setIsLeaving(false);
        };
        window.addEventListener('pageshow', onPageShow);
        return () => window.removeEventListener('pageshow', onPageShow);
    }, []);

    const openAnew = (event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || !opensInThisTab(event)) return;
        event.preventDefault();
        if (isLeaving) return;
        setIsLeaving(true);
        void openDocument(href).then(setIsLeaving);
    };

    return (
        <a
            ref={ref}
            {...props}
            href={href}
            onClick={openAnew}
            aria-busy={isLeaving || undefined}
            className={cn(className, isLeaving && 'animate-pulse cursor-progress')}
        />
    );
});

/**
 * Workspace-aware drop-in replacement for next-intl's Link.
 *
 * A link into another workspace loads a new document, as the workspace switcher does. Otherwise a
 * save still waiting on this page would be sent to the new address and run in that workspace. The
 * saves of this page finish first.
 */
export const Link = forwardRef<ComponentRef<typeof navigationBase.Link>, LinkProps>(
    function WorkspaceLink({ href, ...props }, ref) {
        const pathname = navigationBase.usePathname();
        const scopedHref = withWorkspaceHref(href as WorkspaceNavigableHref, pathname) as LinkHref;
        if (leadsIntoAnotherOrganization(scopedHref, pathname)) {
            return <NewDocumentLink ref={ref} {...anchorProps(props)} href={scopedHref} />;
        }
        return <navigationBase.Link ref={ref} href={scopedHref} {...props} />;
    },
);

/** Workspace-aware drop-in replacement for next-intl's client router. */
export function useRouter(): ReturnType<typeof navigationBase.useRouter> {
    const router = navigationBase.useRouter();
    const pathname = navigationBase.usePathname();

    return useMemo(() => {
        type Router = ReturnType<typeof navigationBase.useRouter>;
        const push: Router['push'] = ((href: WorkspaceNavigableHref, options?: unknown) =>
            router.push(
                withWorkspaceHref(href, pathname) as never,
                options as never,
            )) as Router['push'];
        const replace: Router['replace'] = ((href: WorkspaceNavigableHref, options?: unknown) =>
            router.replace(
                withWorkspaceHref(href, pathname) as never,
                options as never,
            )) as Router['replace'];
        const prefetch: Router['prefetch'] = ((href: WorkspaceNavigableHref, options?: unknown) =>
            router.prefetch(
                withWorkspaceHref(href, pathname) as never,
                options as never,
            )) as Router['prefetch'];

        return { ...router, push, replace, prefetch };
    }, [pathname, router]);
}

export const usePathname = navigationBase.usePathname;
