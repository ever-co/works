/**
 * A double for the Trigger.dev SDK `logger` whose methods need `this`, as the
 * real ones do.
 *
 * The SDK logger is a class instance: `logger.info(...)` works, while a method
 * taken off it and called bare (`const log = logger.info; log(...)`) throws
 * `Cannot read properties of undefined (reading '_LoggerAPI')`. A plain
 * `vi.fn()` does not care about `this`, so a spec that mocks the logger with
 * bare mocks passes on code that fails on a real worker. That is how
 * `app-build-sweep` came to report `failed: sweepFailed` on every tick: the
 * sweep ran, the bare call threw, and the task's own `catch` reported the throw.
 *
 * Each method here throws that same error unless it is called on the logger
 * itself, and otherwise forwards to the sink given for its level, so a spec
 * keeps its `toHaveBeenCalledWith` assertions.
 */

export const THIS_BOUND_LOGGER_LEVELS = ['info', 'warn', 'error', 'debug', 'log'] as const;

export type ThisBoundLoggerLevel = (typeof THIS_BOUND_LOGGER_LEVELS)[number];

type Sink = (...args: unknown[]) => unknown;

export type ThisBoundLogger = Record<ThisBoundLoggerLevel, Sink>;

/** The SDK's own message for a logger method called without its logger. */
export const UNBOUND_LOGGER_CALL_MESSAGE =
    "Cannot read properties of undefined (reading '_LoggerAPI')";

export function createThisBoundLogger(
    sinks: Partial<Record<ThisBoundLoggerLevel, Sink>> = {},
): ThisBoundLogger {
    const logger = {} as ThisBoundLogger;
    for (const level of THIS_BOUND_LOGGER_LEVELS) {
        logger[level] = function (this: unknown, ...args: unknown[]) {
            if (this !== logger) throw new TypeError(UNBOUND_LOGGER_CALL_MESSAGE);
            return sinks[level]?.(...args);
        };
    }
    return logger;
}
