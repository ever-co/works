import type { Agent } from '../entities/agent.entity';
import type { User } from '../entities/user.entity';

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether a name is an e-mail address, which is never shown as a chat author's name. */
export function looksLikeEmailAddress(text: string): boolean {
    return EMAIL_ADDRESS.test(text.trim());
}

/** A person's name beside their chat messages: their display name, else their username. */
export function personDisplayName(
    user: Pick<User, 'username'> & { displayName?: string | null },
): string | undefined {
    const candidates = [user.displayName, user.username];
    for (const candidate of candidates) {
        if (typeof candidate !== 'string') {
            continue;
        }
        const name = candidate.trim();
        if (name.length === 0) {
            continue;
        }
        if (looksLikeEmailAddress(name)) {
            continue;
        }
        return name;
    }
    return undefined;
}

/** Where the names of chat authors are read from. */
/** Each reader answers `null` for an author the account does not have, `undefined` when it cannot tell. */
export interface ChatAuthorNameSources {
    findUser(
        id: string,
    ): Promise<(Pick<User, 'username'> & { displayName?: string | null }) | null | undefined>;
    findAgent(id: string): Promise<Pick<Agent, 'name'> | null | undefined>;
}

/** A reader of people or Agents by id, as their repositories offer one. */
interface FindsById<T> {
    findById(id: string): Promise<T | null>;
}

/**
 * The names of chat authors for one listing, read from the repositories at hand. Without
 * a people repository, only Agents are named.
 */
export function chatAuthorNamesFrom(
    users: FindsById<Pick<User, 'username'> & { displayName?: string | null }> | undefined,
    agents: FindsById<Pick<Agent, 'name'>> | undefined,
): ChatAuthorNames {
    return new ChatAuthorNames({
        findUser: async (id) => {
            if (!users) {
                return undefined;
            }
            return users.findById(id);
        },
        findAgent: async (id) => {
            if (!agents) {
                return undefined;
            }
            return agents.findById(id);
        },
    });
}

/**
 * The names of chat authors, each read once: a person's display name or username, never an
 * e-mail address, and an Agent's name. A line of the app, an integration, a deleted account
 * or a failed read has none.
 */
/** What the account says about one author: the name to show, or that it no longer has them. */
interface AuthorReading {
    name?: string;
    gone: boolean;
}

const UNKNOWN_AUTHOR: AuthorReading = { gone: false };

function readingOf(name: string | undefined): AuthorReading {
    if (!name) {
        return UNKNOWN_AUTHOR;
    }
    return { name, gone: false };
}

function agentName(agent: Pick<Agent, 'name'>): string | undefined {
    const name = agent.name?.trim();
    if (!name) {
        return undefined;
    }
    return name;
}

export class ChatAuthorNames {
    private readonly readings = new Map<string, Promise<AuthorReading>>();

    constructor(private readonly sources: ChatAuthorNameSources) {}

    async nameOf(authorType: string, authorId: string | null): Promise<string | undefined> {
        const reading = await this.readingOf(authorType, authorId);
        return reading.name;
    }

    /** The author is a person or an Agent the account no longer has. */
    async isGone(authorType: string, authorId: string | null): Promise<boolean> {
        const reading = await this.readingOf(authorType, authorId);
        return reading.gone;
    }

    private readingOf(authorType: string, authorId: string | null): Promise<AuthorReading> {
        if (!authorId) {
            return Promise.resolve(UNKNOWN_AUTHOR);
        }
        const key = `${authorType}:${authorId}`;
        let reading = this.readings.get(key);
        if (!reading) {
            reading = this.read(authorType, authorId).catch(() => UNKNOWN_AUTHOR);
            this.readings.set(key, reading);
        }
        return reading;
    }

    private async read(authorType: string, authorId: string): Promise<AuthorReading> {
        if (authorType === 'user') {
            const user = await this.sources.findUser(authorId);
            return this.readingOfFound(user, personDisplayName);
        }
        if (authorType === 'agent') {
            const agent = await this.sources.findAgent(authorId);
            return this.readingOfFound(agent, agentName);
        }
        return UNKNOWN_AUTHOR;
    }

    private readingOfFound<T>(
        found: T | null | undefined,
        nameOf: (author: T) => string | undefined,
    ): AuthorReading {
        if (found === null) {
            return { gone: true };
        }
        if (found === undefined) {
            return UNKNOWN_AUTHOR;
        }
        return readingOf(nameOf(found));
    }
}
