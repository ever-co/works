import { buildWorkspaceHref, parseWorkspacePath } from './workspace-scope';

/** Opens a page of the workspace this tab shows. Whatever is typed in this tab stays. */
export function openInNewTab(href: string): void {
    const workspace = parseWorkspacePath(window.location.pathname);
    window.open(buildWorkspaceHref(workspace, href), '_blank', 'noopener');
}
