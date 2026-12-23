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
export interface ChatAuthorNameSources {
    findUser(
        id: string,
    ): Promise<(Pick<User, 'username'> & { displayName?: string | null }) | null>;
    findAgent(id: string): Promise<Pick<Agent, 'name'> | null>;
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
                return null;
            }
            return users.findById(id);
        },
        findAgent: async (id) => {
            if (!agents) {
                return null;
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
export class ChatAuthorNames {
    private readonly names = new Map<string, Promise<string | undefined>>();

    constructor(private readonly sources: ChatAuthorNameSources) {}

    nameOf(authorType: string, authorId: string | null): Promise<string | undefined> {
        if (!authorId) {
            return Promise.resolve(undefined);
        }
        const key = `${authorType}:${authorId}`;
        let name = this.names.get(key);
        if (!name) {
            name = this.read(authorType, authorId).catch(() => undefined);
            this.names.set(key, name);
        }
        return name;
    }

    private async read(authorType: string, authorId: string): Promise<string | undefined> {
        if (authorType === 'user') {
            const user = await this.sources.findUser(authorId);
            if (!user) {
                return undefined;
            }
            return personDisplayName(user);
        }
        if (authorType === 'agent') {
            const agent = await this.sources.findAgent(authorId);
            const name = agent?.name?.trim();
            if (!name) {
                return undefined;
            }
            return name;
        }
        return undefined;
    }
}
