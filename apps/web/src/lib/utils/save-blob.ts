/** Hands a file built in the page to the browser's own download. */
export function saveBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // The browser has to start the download before the address goes away.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
