/** `GET /api/tasks/:id/watchers`: whether the reader watches the Task, and how many people do. */
export interface TaskWatchState {
    watching: boolean;
    count: number;
    /** The reader may open the Task only because they watch it: stopping closes it to them. */
    unwatchEndsAccess: boolean;
}
