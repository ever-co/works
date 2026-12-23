type ModifierKeys = Pick<MouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;

export function opensInThisTab(click: ModifierKeys, link: HTMLAnchorElement): boolean {
    const withModifier = click.metaKey || click.ctrlKey || click.shiftKey || click.altKey;
    const inThisTab = link.target === '' || link.target === '_self';
    const isDownload = link.hasAttribute('download');
    return inThisTab && !withModifier && !isDownload;
}
