/**
 * Inbox → a Task's thread. The Inbox closes and opens decisions, the thread is
 * where the people and the Agents of the Task read what happened to them.
 *
 * A leaf file with no runtime imports, like `inbox-producer.port.ts`: the tasks
 * module imports the agents graph the Inbox stands on, so the Inbox cannot
 * import it back. The API binds the token to `TaskChatService`, and
 * `InboxAnswerUndoService` injects it `@Optional()`: unbound, nothing is posted.
 */
export const INBOX_TASK_THREAD = 'INBOX_TASK_THREAD' as const;

export interface InboxAnswerWithdrawnInput {
    userId: string;
    taskId: string;
    /** The title of the decision whose answer was taken back. Never the answer. */
    question: string;
}

export interface InboxApprovedActionInput {
    userId: string;
    taskId: string;
    /** The title of the decision, never the reason: that one belongs to its owner. */
    action: string;
    done: boolean;
}

export interface InboxTaskThread {
    answerWithdrawn(input: InboxAnswerWithdrawnInput): Promise<void>;
    /** An action the trust ladder had stopped was approved, and done or not. */
    approvedActionFinished?(input: InboxApprovedActionInput): Promise<void>;
}
