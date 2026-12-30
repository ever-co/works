/** A part of a Work's content, or `content` for all of it when its repository could not be read. */
export type WorkContentPart =
    | 'items'
    | 'categories'
    | 'tags'
    | 'collections'
    | 'siteConfig'
    | 'comparisons'
    | 'markdownTemplate'
    | 'content';

/**
 * Where a part that could not be read sits in the export's rows: a field of one Task or
 * Skill, a part of a Work's content, or the text of one comparison of a Work. A copy
 * written before, such as the GitHub sync's repository, keeps its own value there instead
 * of the empty one.
 */
export type UnreadPlace =
    | {
          section: 'tasks';
          slug: string;
          field: 'assignees' | 'reviewers' | 'approvers' | 'chat' | 'chatMessagesLeftOut';
      }
    | { section: 'skills'; slug: string; field: 'bindings' | 'files' }
    | { section: 'works'; slug: string; field: WorkContentPart }
    | { section: 'comparisons'; workSlug: string; slug: string };

/**
 * The parts an export could not read, named in the file: a failed read still leaves its
 * part empty so the export goes through, and without a line a person would take an empty
 * part for one that had nothing in it. It also keeps the Works whose data repository holds
 * nothing at all, which no line names: that repository was read.
 */
export class ExportUnreadParts {
    private readonly named: string[] = [];
    private readonly placed: UnreadPlace[] = [];
    private readonly emptyRepositories: string[] = [];

    /** The value `reading` gives, or `fallback` with the part named when it fails. */
    async readOr<T>(
        reading: Promise<T>,
        fallback: T,
        owner: string,
        part: string,
        place?: UnreadPlace,
    ): Promise<T> {
        try {
            return await reading;
        } catch {
            this.exportedWithout(owner, part, place);
            return fallback;
        }
    }

    /** `Task T-5: exported without its chat messages, which could not be read`. */
    exportedWithout(owner: string, part: string, place?: UnreadPlace): void {
        this.named.push(`${owner}: exported without ${part}, which could not be read`);
        if (place) {
            this.placed.push(place);
        }
    }

    /** `Agent Scout: not exported, because it could not be read`. */
    notExported(owner: string): void {
        this.named.push(`${owner}: not exported, because it could not be read`);
    }

    /** `Tasks: none exported, because their list could not be read`. */
    noneExported(kind: string): void {
        this.named.push(`${kind}: none exported, because their list could not be read`);
    }

    /**
     * The data repository of the Work `workSlug` holds no Work data, as one made again empty
     * or with only a README: a copy made before keeps its own content rather than take that
     * for a Work the person emptied.
     */
    foundEmptyRepository(workSlug: string): void {
        this.emptyRepositories.push(workSlug);
    }

    get lines(): string[] {
        return [...this.named];
    }

    /** The places of the parts named with one, in the order they were named. */
    get places(): UnreadPlace[] {
        return [...this.placed];
    }

    /** The Works whose data repository holds no Work data, in the order they were found. */
    get worksWithEmptyRepository(): string[] {
        return [...this.emptyRepositories];
    }
}
