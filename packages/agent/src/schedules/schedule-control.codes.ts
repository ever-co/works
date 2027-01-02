/**
 * Schedules — machine codes carried in the body of a refused control.
 *
 * Kept in their own dependency-free file so both the owning domain services
 * (Tasks, Agents) and the Schedules control service can throw the same code
 * without importing each other. The web client maps each code to a
 * translated sentence; the code itself is never shown.
 */

/** A fire of this Schedule is still queued or running. */
export const SCHEDULE_ALREADY_RUNNING = 'SCHEDULE_ALREADY_RUNNING' as const;

/** No Agent can be resolved to execute the Schedule. */
export const SCHEDULE_NO_AGENT = 'SCHEDULE_NO_AGENT' as const;

/** The Agent (or other owner) that would run the Schedule is archived. */
export const SCHEDULE_OWNER_ARCHIVED = 'SCHEDULE_OWNER_ARCHIVED' as const;

/** The credit balance cannot cover the run — it was parked, not started. */
export const SCHEDULE_CREDITS_EXHAUSTED = 'SCHEDULE_CREDITS_EXHAUSTED' as const;

/**
 * Pausing a Mission tick pauses the whole Mission, so the caller must say
 * explicitly that they understand that before anything is written.
 */
export const MISSION_PAUSE_NOT_ACKNOWLEDGED = 'MISSION_PAUSE_NOT_ACKNOWLEDGED' as const;

/**
 * The control does not apply to this row (for example run-now on an inbound
 * Trigger, which fires on an external event). The body carries the same
 * `reasonKey` the row's control descriptor already declared.
 */
export const SCHEDULE_CONTROL_UNAVAILABLE = 'SCHEDULE_CONTROL_UNAVAILABLE' as const;

/** The addressed Task is not a recurring template. */
export const SCHEDULE_NOT_RECURRING = 'SCHEDULE_NOT_RECURRING' as const;

/**
 * A recurring template is at its open-instance limit (`recurrenceMaxOpenInstances`): run-now
 * would add one more unfinished instance. The body names the open ones; `force: true` runs it
 * anyway.
 */
export const SCHEDULE_TOO_MANY_OPEN = 'SCHEDULE_TOO_MANY_OPEN' as const;

/** Only a recurring Task has a form that can be copied (AW-10 FR-22). */
export const SCHEDULE_NOT_DUPLICABLE = 'SCHEDULE_NOT_DUPLICABLE' as const;

/** Only a recurring Task can be handed to another Agent (AW-10 FR-22). */
export const SCHEDULE_NOT_REASSIGNABLE = 'SCHEDULE_NOT_REASSIGNABLE' as const;

/** The Agent a Schedule would be handed to is archived. */
export const AGENT_ARCHIVED = 'AGENT_ARCHIVED' as const;

/** More schedules at once than one pause may cover. Nothing was written. */
export const SCHEDULE_SCOPE_TOO_LARGE = 'SCHEDULE_SCOPE_TOO_LARGE' as const;

/** Nothing in this scope is on and can be paused by this person. */
export const SCHEDULE_NOTHING_TO_PAUSE = 'SCHEDULE_NOTHING_TO_PAUSE' as const;

/** Pausing a whole workspace asks for the typed word first. */
export const SCHEDULE_CONFIRMATION_REQUIRED = 'SCHEDULE_CONFIRMATION_REQUIRED' as const;

/** A pause of many schedules can be undone for a short time only. */
export const UNDO_WINDOW_CLOSED = 'UNDO_WINDOW_CLOSED' as const;

export const ALREADY_UNDONE = 'ALREADY_UNDONE' as const;

/** A kind of schedule could not be read just now, so an undo would miss some. Nothing was written. */
export const SCHEDULE_SOURCES_UNAVAILABLE = 'SCHEDULE_SOURCES_UNAVAILABLE' as const;

export type ScheduleControlCode =
    | typeof SCHEDULE_ALREADY_RUNNING
    | typeof SCHEDULE_NO_AGENT
    | typeof SCHEDULE_OWNER_ARCHIVED
    | typeof SCHEDULE_CREDITS_EXHAUSTED
    | typeof MISSION_PAUSE_NOT_ACKNOWLEDGED
    | typeof SCHEDULE_CONTROL_UNAVAILABLE
    | typeof SCHEDULE_NOT_RECURRING
    | typeof SCHEDULE_TOO_MANY_OPEN
    | typeof SCHEDULE_NOT_DUPLICABLE
    | typeof SCHEDULE_NOT_REASSIGNABLE
    | typeof AGENT_ARCHIVED
    | typeof SCHEDULE_SCOPE_TOO_LARGE
    | typeof SCHEDULE_NOTHING_TO_PAUSE
    | typeof SCHEDULE_CONFIRMATION_REQUIRED
    | typeof UNDO_WINDOW_CLOSED
    | typeof ALREADY_UNDONE
    | typeof SCHEDULE_SOURCES_UNAVAILABLE;
