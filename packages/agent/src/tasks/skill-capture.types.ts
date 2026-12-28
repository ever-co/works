/**
 * Payload of the `skill-capture-from-run` job: write the Skill a person asked
 * for from a finished run.
 *
 * The run's text never travels in it. The consumer reads the run again from
 * the database, so what crosses the queue is ids and the person's own note.
 */
export interface SkillCapturePayload {
    /** The placeholder `skills` row the draft is written into. */
    readonly skillId: string;

    /** The finished run the Skill is drafted from. */
    readonly runId: string;

    /** Owner of both. Every read and write of the consumer is scoped to it. */
    readonly userId: string;

    /** One line telling the drafting model what to stress. */
    readonly emphasis?: string;

    /** The person typed the title: the draft keeps the one on the row. */
    readonly keepTitle?: boolean;
}
