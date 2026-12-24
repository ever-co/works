/**
 * The parts an export could not read, named in the file: a failed read still leaves its
 * part empty so the export goes through, and without a line a person would take an empty
 * part for one that had nothing in it.
 */
export class ExportUnreadParts {
    private readonly named: string[] = [];

    /** The value `reading` gives, or `fallback` with the part named when it fails. */
    async readOr<T>(reading: Promise<T>, fallback: T, owner: string, part: string): Promise<T> {
        try {
            return await reading;
        } catch {
            this.exportedWithout(owner, part);
            return fallback;
        }
    }

    /** `Task T-5: exported without its chat messages, which could not be read`. */
    exportedWithout(owner: string, part: string): void {
        this.named.push(`${owner}: exported without ${part}, which could not be read`);
    }

    /** `Agent Scout: not exported, because it could not be read`. */
    notExported(owner: string): void {
        this.named.push(`${owner}: not exported, because it could not be read`);
    }

    /** `Tasks: none exported, because their list could not be read`. */
    noneExported(kind: string): void {
        this.named.push(`${kind}: none exported, because their list could not be read`);
    }

    get lines(): string[] {
        return [...this.named];
    }
}
