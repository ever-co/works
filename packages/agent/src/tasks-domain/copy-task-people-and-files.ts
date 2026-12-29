import type { EntityManager } from 'typeorm';
import type { TaskRepository } from '../database/repositories/task.repository';
import type {
    TaskApproverRepository,
    TaskAttachmentRepository,
    TaskReviewerRepository,
} from '../database/repositories/task-side.repositories';
import type { TaskApprover } from '../entities/task-approver.entity';
import type { TaskAttachment } from '../entities/task-attachment.entity';
import type { TaskReviewer } from '../entities/task-reviewer.entity';
import type { Task } from '../entities/task.entity';

type ApproverRows = Pick<TaskApproverRepository, 'findByTaskId' | 'add'>;
type ReviewerRows = Pick<TaskReviewerRepository, 'findByTaskId' | 'add'>;
type AttachmentRows = Pick<TaskAttachmentRepository, 'findByTaskId' | 'add'>;

/** The tables beside a Task that its copies take over. One that is missing is left out. */
export interface TaskSideTables {
    approvers?: ApproverRows | null;
    reviewers?: ReviewerRows | null;
    attachments?: AttachmentRows | null;
}

/** What a copy takes over from its template besides the assignees. */
export interface TaskPeopleAndFiles {
    approvers: TaskApprover[];
    reviewers: TaskReviewer[];
    files: TaskAttachment[];
}

/** A result belongs to the one piece of work it came from, so it stays behind. */
async function readInputFiles(
    attachments: AttachmentRows | null | undefined,
    taskId: string,
): Promise<TaskAttachment[]> {
    const rows = (await attachments?.findByTaskId(taskId)) ?? [];
    return rows.filter((row) => row.role !== 'result');
}

export async function readPeopleAndFiles(
    tables: TaskSideTables,
    taskId: string,
): Promise<TaskPeopleAndFiles> {
    return {
        approvers: (await tables.approvers?.findByTaskId(taskId)) ?? [],
        reviewers: (await tables.reviewers?.findByTaskId(taskId)) ?? [],
        files: await readInputFiles(tables.attachments, taskId),
    };
}

/** Every approval starts open again: only who is asked is taken over. */
async function addApprovers(
    approvers: ApproverRows | null | undefined,
    copyId: string,
    rows: readonly TaskApprover[],
    manager?: EntityManager,
): Promise<void> {
    for (const { approverType, approverId } of rows) {
        await approvers?.add(copyId, approverType, approverId, manager);
    }
}

/** All or nothing: the first row that can't be written ends it, for a caller with a transaction. */
export async function addPeopleAndFiles(
    tables: TaskSideTables,
    copyId: string,
    rows: TaskPeopleAndFiles,
    manager?: EntityManager,
): Promise<void> {
    await addApprovers(tables.approvers, copyId, rows.approvers, manager);
    for (const { reviewerType, reviewerId } of rows.reviewers) {
        await tables.reviewers?.add(copyId, reviewerType, reviewerId, manager);
    }
    for (const { uploadId, filename } of rows.files) {
        await tables.attachments?.add(copyId, uploadId, 'initial', manager, filename ?? null);
    }
}

/**
 * The copy a fire makes, together with the approvers of its template. A copy without them would be
 * finished without anybody being asked, so either both are written or neither.
 */
export async function createCopyWithApprovers(
    tasks: Pick<TaskRepository, 'create' | 'createWith'>,
    approvers: ApproverRows | null | undefined,
    templateId: string,
    copy: Partial<Task>,
): Promise<Task> {
    const rows = (await approvers?.findByTaskId(templateId)) ?? [];
    if (rows.length === 0) return tasks.create(copy);
    return tasks.createWith(copy, (created, manager) =>
        addApprovers(approvers, created.id, rows, manager),
    );
}

/**
 * The reviewers and the files of the template, row by row like its assignees: one that can't be
 * taken over is logged, and the copy still does its work.
 */
export async function copyReviewersAndFiles(
    tables: Pick<TaskSideTables, 'reviewers' | 'attachments'>,
    templateId: string,
    copyId: string,
    warn: (message: string) => void,
): Promise<void> {
    const attempt = async (what: string, work: () => Promise<unknown>): Promise<void> => {
        try {
            await work();
        } catch (error) {
            warn(`Copy ${copyId} of recurring Task ${templateId}: ${what} left out: ${error}`);
        }
    };

    await attempt('the reviewers', async () => {
        const rows = (await tables.reviewers?.findByTaskId(templateId)) ?? [];
        for (const { reviewerType, reviewerId } of rows) {
            await attempt(`reviewer ${reviewerId}`, async () =>
                tables.reviewers?.add(copyId, reviewerType, reviewerId),
            );
        }
    });
    await attempt('the files', async () => {
        const files = await readInputFiles(tables.attachments, templateId);
        for (const { uploadId, filename } of files) {
            await attempt(`file ${uploadId}`, async () =>
                tables.attachments?.add(copyId, uploadId, 'initial', undefined, filename ?? null),
            );
        }
    });
}
