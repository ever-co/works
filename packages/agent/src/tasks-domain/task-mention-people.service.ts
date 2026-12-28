import { Injectable } from '@nestjs/common';
import type { ConversationMentionCandidate } from '@ever-works/contracts';
import { ownershipScopeOf } from '../database/ownership-scope';
import { TaskRepository } from '../database/repositories/task.repository';
import { UserRepository } from '../database/repositories/user.repository';
import type { Agent } from '../entities/agent.entity';
import type { Task } from '../entities/task.entity';
import type { User } from '../entities/user.entity';
import {
    RecordAccessPolicy,
    sharesTenantOf,
    type TaskReader,
} from '../record-visibility/record-access-policy.service';
import { personDisplayName } from './task-chat-author-names';

/** Somebody to pick after an `@` in a Task's chat; the message carries their `slug`. */
export type TaskMentionCandidate = ConversationMentionCandidate;

const MAX_CANDIDATES = 8;
/** Room kept for Agents when more people match than fit. */
const MIN_AGENT_CANDIDATES = 3;
/** `@` words of one message looked up as people; the ones past it stay plain text. */
const MAX_LOOKED_UP_NAMES = 20;
/** An `@` inside a word is an e-mail address or a handle, which names nobody. */
const PERSON_MENTION_RE = /(?<![\p{L}\p{N}_.+-])@([a-z0-9-]{1,80})\b/gu;

/** An Agent whose short name works in the chat of the Task's owner. */
export type MentionableAgent = Pick<Agent, 'id' | 'slug' | 'name' | 'status'>;

function personCandidate(person: TaskReader): TaskMentionCandidate {
    const name = personDisplayName(person) ?? person.slug;
    return { type: 'user', id: person.id, slug: person.slug, name, status: null };
}

function agentCandidate(agent: MentionableAgent): TaskMentionCandidate {
    const name = agent.name ?? agent.slug;
    return { type: 'agent', id: agent.id, slug: agent.slug, name, status: agent.status ?? null };
}

function matches(candidate: TaskMentionCandidate, search: string): boolean {
    const wanted = search.toLowerCase();
    return [candidate.name, candidate.slug].some((name) => name.toLowerCase().includes(wanted));
}

function startsWith(candidate: TaskMentionCandidate, search: string): boolean {
    const wanted = search.toLowerCase();
    return [candidate.name, candidate.slug].some((name) => name.toLowerCase().startsWith(wanted));
}

function startsWithFirst(
    candidates: readonly TaskMentionCandidate[],
    search: string,
): TaskMentionCandidate[] {
    const first = candidates.filter((candidate) => startsWith(candidate, search));
    const rest = candidates.filter((candidate) => !startsWith(candidate, search));
    return [...first, ...rest];
}

/** The short names a message mentions, each once, in the order they appear. */
export function mentionedNames(body: string): string[] {
    const names = new Set<string>();
    for (const match of body.matchAll(PERSON_MENTION_RE)) {
        names.add(match[1]);
    }
    return [...names];
}

/**
 * The people a Task's chat can mention: those who may already read the Task. Anyone else
 * is treated like a name that does not exist, so a mention never opens a Task to somebody
 * and never tells the author who has an account.
 */
@Injectable()
export class TaskMentionPeopleService {
    constructor(
        private readonly tasks: TaskRepository,
        private readonly users: UserRepository,
        private readonly accessPolicy: RecordAccessPolicy,
    ) {}

    /** The people `body` mentions, by short name. `agentSlugs` are taken by Agents. */
    async mentionedIn(
        body: string,
        task: Task,
        agentSlugs: ReadonlyMap<string, string> = new Map(),
    ): Promise<Map<string, string>> {
        const names = mentionedNames(body).filter((name) => !agentSlugs.has(name));
        const people = new Map<string, string>();
        for (const name of names.slice(0, MAX_LOOKED_UP_NAMES)) {
            const person = await this.readerNamed(name, task);
            if (person) people.set(name, person.id);
        }
        return people;
    }

    /**
     * Whom to pick from for what was typed after the `@`: people who may read the Task,
     * without the one typing, then the Agents given. A person whose short name an Agent has
     * is left out, since that name reaches the Agent.
     */
    async candidates(
        task: Task,
        typedBy: string,
        typed: string,
        agents: readonly MentionableAgent[],
    ): Promise<TaskMentionCandidate[]> {
        const search = typed.trim();
        const readers = await this.accessPolicy.findTaskReaders(task, {
            search,
            exceptUserId: typedBy,
            limit: MAX_CANDIDATES,
        });
        const agentSlugs = new Set(agents.map((agent) => agent.slug));
        const people = readers
            .filter((person) => !agentSlugs.has(person.slug))
            .map(personCandidate);
        const matchingAgents = agents.map(agentCandidate).filter((agent) => matches(agent, search));
        const roomForAgents = Math.max(MIN_AGENT_CANDIDATES, MAX_CANDIDATES - people.length);
        const shownAgents = startsWithFirst(matchingAgents, search).slice(0, roomForAgents);
        const shownPeople = startsWithFirst(people, search).slice(
            0,
            MAX_CANDIDATES - shownAgents.length,
        );
        return [...shownPeople, ...shownAgents];
    }

    private async readerNamed(name: string, task: Task): Promise<User | null> {
        const person = await this.users.findBySlug(name);
        if (!person?.isActive) return null;
        if (!sharesTenantOf(task, person)) return null;
        const mayRead = await this.mayRead(person.id, task);
        if (!mayRead) return null;
        return person;
    }

    /** The rule by which the chat itself opens to its readers, asked for this person. */
    private async mayRead(personId: string, task: Task): Promise<boolean> {
        if (task.userId === personId) return true;
        const scope = ownershipScopeOf(task);
        if (!scope.organizationId) return false;
        const reader = await this.accessPolicy.contextFor(
            { kind: 'user', userId: personId },
            scope,
        );
        const visible = await this.tasks.findVisibleById(task.id, reader, scope);
        return visible !== null;
    }
}
