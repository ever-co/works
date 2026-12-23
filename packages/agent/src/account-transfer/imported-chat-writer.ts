import {
    CHAT_INSERT_GROUP,
    type TaskChatMessageRepository,
} from '../database/repositories/task-side.repositories';
import type { TaskChatMessage } from '../entities/task-chat-message.entity';

interface PendingRow {
    taskId: string;
    row: Partial<TaskChatMessage>;
}

/**
 * Writes the chat messages of the Tasks an import creates, the messages of many Tasks in one
 * insert, in the order they come. When an insert fails, its messages are written one by one,
 * so a message that cannot be stored loses only itself. It counts what it wrote for each Task.
 */
export class ImportedChatWriter {
    private readonly pending: PendingRow[] = [];
    private readonly written = new Map<string, number>();
    private failures = 0;
    private firstFailure: string | undefined;

    constructor(
        private readonly repository: Pick<TaskChatMessageRepository, 'insertMany'>,
        private readonly groupSize = CHAT_INSERT_GROUP,
    ) {}

    /** Adds a Task's messages, and writes every group that is full. */
    async add(taskId: string, rows: Partial<TaskChatMessage>[]): Promise<void> {
        for (const row of rows) {
            this.pending.push({ taskId, row });
        }
        while (this.pending.length >= this.groupSize) {
            await this.writeGroup(this.pending.splice(0, this.groupSize));
        }
    }

    /** Writes what is left. */
    async flush(): Promise<void> {
        if (this.pending.length === 0) {
            return;
        }
        await this.writeGroup(this.pending.splice(0));
    }

    writtenFor(taskId: string): number {
        return this.written.get(taskId) ?? 0;
    }

    /** How many messages could not be written, and why the first one failed. */
    get notWritten(): { count: number; reason: string | undefined } {
        return { count: this.failures, reason: this.firstFailure };
    }

    private async writeGroup(group: PendingRow[]): Promise<void> {
        try {
            await this.repository.insertMany(group.map((pending) => pending.row));
        } catch {
            await this.writeOneByOne(group);
            return;
        }
        for (const pending of group) {
            this.countWritten(pending.taskId);
        }
    }

    private async writeOneByOne(group: PendingRow[]): Promise<void> {
        for (const pending of group) {
            try {
                await this.repository.insertMany([pending.row]);
                this.countWritten(pending.taskId);
            } catch (err) {
                this.countFailure(err);
            }
        }
    }

    private countWritten(taskId: string): void {
        this.written.set(taskId, this.writtenFor(taskId) + 1);
    }

    private countFailure(err: unknown): void {
        this.failures += 1;
        if (this.firstFailure !== undefined) {
            return;
        }
        if (err instanceof Error) {
            this.firstFailure = err.message;
            return;
        }
        this.firstFailure = String(err);
    }
}
