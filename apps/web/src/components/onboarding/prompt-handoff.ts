import { sanitizePrompt } from '@/lib/utils/sanitize';

/**
 * EW-617 — the hand-off from the ever.works home page.
 *
 * The home-page prompt box sends the visitor to
 * `app.ever.works/onboarding#prompt=…&corrId=…[&type=…][&attachments=…][&files=…][&left=…][&repos=…]`
 * (a fragment, so the prompt never reaches a server log). `?prompt=` in the
 * query is the older form and still accepted.
 *
 * `type` is the chip the visitor picked under the box ("Directory Website",
 * "Blog", …). It is removed from the URL and, where it names a generated
 * Work kind, sent to quick-create as that kind.
 *
 * `repos` are the repository links added under the box, `attachments` the ids of uploaded files.
 * `files` is the API's signed note that lets the new Work take these files over, and every `left`
 * is the name of a file the note does not hold.
 */
export interface PromptHandoff {
    /**
     * Sanitised and bounded to the 5000 characters the API accepts, followed by the links of the
     * repositories the visitor added.
     */
    readonly prompt: string;
    /** The prompt was longer than that, so its end is missing. */
    readonly shortened?: true;
    /** The names of attached files that stayed behind. */
    readonly leftFiles?: readonly string[];
    /** Files were attached, but nothing says which of them came along, so none did. */
    readonly filesLeft?: true;
    /** Lets the new Work take over the attached files, for one hour. */
    readonly filesNote?: string;
    /** The Work kind for the chip the visitor picked, when it has one. */
    readonly kind?: HandoffWorkKind;
    /** The same URL with the consumed keys removed, for `history.replaceState`. */
    readonly cleanedHref: string;
}

export type HandoffWorkKind =
    'website' | 'landing-page' | 'blog' | 'directory' | 'awesome-repo' | 'knowledge-base' | 'store';

const CONSUMED_KEYS = [
    'prompt',
    'corrId',
    'type',
    'repos',
    'attachments',
    'files',
    'left',
] as const;
/** `/onboarding`, optionally locale-prefixed (`/en/onboarding`) or with a trailing slash. */
const ONBOARDING_PATH = /^(?:\/[a-z]{2}(?:-[A-Za-z]{2})?)?\/onboarding\/?$/;
const PROMPT_MAX_LENGTH = 5000;
/** Ten names and the sign that there are more. */
const LEFT_FILES_MAX = 11;
const LEFT_FILE_NAME_MAX_LENGTH = 100;
/** The API refuses a longer or differently built note, and with it the whole start. */
const FILES_NOTE = /^(?=.{3,8000}$)[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * Home-page chip → Work kind. Only chips that name a generated kind the
 * create path offers are mapped; every other chip (`mission`, `idea`, and
 * `company`, which only the Register-Company flow may set) leaves the kind to
 * the platform default. `repo` and `app` are not home-page chips
 * and need a repository URL, so they are never set from here.
 */
const KIND_BY_LANDING_TYPE: Readonly<Record<string, HandoffWorkKind>> = {
    website: 'website',
    'landing-page': 'landing-page',
    landing: 'landing-page',
    blog: 'blog',
    'directory-website': 'directory',
    directory: 'directory',
    'awesome-repo': 'awesome-repo',
    'knowledge-base': 'knowledge-base',
    store: 'store',
};

export function landingTypeToWorkKind(
    type: string | null | undefined,
): HandoffWorkKind | undefined {
    if (typeof type !== 'string') return undefined;
    const key = type.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(KIND_BY_LANDING_TYPE, key)
        ? KIND_BY_LANDING_TYPE[key]
        : undefined;
}

const CORRELATION_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** The id the home page gave this start, so that every try of it counts as one. */
export function readCorrelationId(hash: string): string | null {
    const id = new URLSearchParams(hash.replace(/^#/, '')).get('corrId');
    return id && CORRELATION_ID.test(id) ? id : null;
}

export function newCorrelationId(): string {
    // Missing on a page served over plain HTTP.
    if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
    return `corr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The prompt without its lines that are only a link: they say nothing for a Work's name. */
export function withoutLinkLines(prompt: string): string {
    const lines = prompt.split('\n').filter((line) => !/^\s*https?:\/\/\S+\s*$/i.test(line));
    return lines.join('\n').trim() || prompt;
}

/** The links in `repos`: a comma-separated list whose entries are encoded once more. */
function readRepositoryLinks(value: string | null): string[] {
    const links = (value ?? '').split(',').flatMap((entry) => {
        try {
            const link = new URL(decodeURIComponent(entry.trim()));
            return link.protocol === 'https:' ? [link.toString()] : [];
        } catch {
            return [];
        }
    });
    return [...new Set(links)];
}

function readLeftFiles(hash: URLSearchParams): string[] {
    const names = hash
        .getAll('left')
        .map((name) => sanitizePrompt(name, LEFT_FILE_NAME_MAX_LENGTH));
    return names.filter(Boolean).slice(0, LEFT_FILES_MAX);
}

/** Each link on a line of its own, as long as the API still accepts the prompt. */
function withLinks(prompt: string, links: readonly string[]): string {
    return links.reduce((text, link) => {
        if (text.includes(link)) return text;
        const longer = `${text}\n${link}`;
        return longer.length > PROMPT_MAX_LENGTH ? text : longer;
    }, prompt);
}

/**
 * Reads the hand-off from a full URL. `null` when there is no usable prompt,
 * or when the URL is not the onboarding page — the dashboard can auto-open the
 * wizard on any page, and pages such as `/tasks/new?prompt=…` own their
 * `prompt`. The wizard then opens as it always did. `corrId` is removed here
 * but read by the wizard itself when it mounts.
 */
export function readPromptHandoff(href: string): PromptHandoff | null {
    let url: URL;
    try {
        url = new URL(href);
    } catch {
        return null;
    }
    if (!ONBOARDING_PATH.test(url.pathname)) return null;

    const hash = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : url.hash);
    const read = (key: string) => url.searchParams.get(key) ?? hash.get(key);

    const wholePrompt = sanitizePrompt(read('prompt') ?? '', Number.POSITIVE_INFINITY);
    if (!wholePrompt) return null;
    const boundedPrompt = sanitizePrompt(wholePrompt, PROMPT_MAX_LENGTH);
    const isShortened = wholePrompt.length > PROMPT_MAX_LENGTH;
    const prompt = withLinks(boundedPrompt, readRepositoryLinks(read('repos')));
    const files = read('files') ?? '';
    const filesNote = FILES_NOTE.test(files) ? files : undefined;
    const leftFiles = readLeftFiles(hash);
    const hasFiles = Boolean(read('attachments')?.trim());
    const areFilesLeft = hasFiles && !filesNote && leftFiles.length === 0;

    const kind = landingTypeToWorkKind(read('type'));

    for (const key of CONSUMED_KEYS) {
        url.searchParams.delete(key);
        hash.delete(key);
    }
    const remainingHash = hash.toString();
    url.hash = remainingHash ? `#${remainingHash}` : '';

    return {
        prompt,
        ...(kind ? { kind } : {}),
        ...(isShortened ? { shortened: true as const } : {}),
        ...(areFilesLeft ? { filesLeft: true as const } : {}),
        ...(filesNote ? { filesNote } : {}),
        ...(leftFiles.length > 0 ? { leftFiles } : {}),
        cleanedHref: url.toString(),
    };
}
