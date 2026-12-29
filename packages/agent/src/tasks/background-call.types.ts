/** A call that ended with an error, as the job worker hears it. */
export interface BackgroundCallFailure {
    readonly status: 'failed';
    readonly message: string;
    /** The status the same error has on an ordinary internal request; absent means 500. */
    readonly httpStatus?: number;
    /** Set for the demo's own refusals, which the worker turns back into the same error. */
    readonly code?: string;
    readonly retryAfterMs?: number;
}

/**
 * The answer to a call whose work goes on in the API after the answer. The
 * worker asks again with the same call id until it is no longer `running`.
 */
export type BackgroundCallState<T> =
    | {
          readonly status: 'running';
          /** Set when another call does this work already: the one to ask for from now on. */
          readonly callId?: string;
      }
    | { readonly status: 'done'; readonly result: T }
    | BackgroundCallFailure
    /** Its server went away in the middle, and it may not be started a second time. */
    | { readonly status: 'lost' };
