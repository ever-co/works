export class AppError extends Error {
    constructor(
        readonly code: string,
        hint: string,
        readonly exitCode = 1,
        readonly details?: unknown,
    ) {
        super(hint);
    }
}

export function usage(hint: string): never {
    throw new AppError('invalid_input', hint, 2);
}

export interface AppResult {
    data: unknown;
    message: string;
    next?: string;
}

/** One compact answer on stdout in scripts. Never serialize a request, session or raw error. */
export async function runApp(json: boolean, action: () => Promise<AppResult | void>) {
    try {
        const result = await action();
        if (!result) return; // Long-running preview or delegated command owns the output.
        const { data, message, next } = result;
        if (json) {
            console.log(
                JSON.stringify({ ok: true, data, ...(next ? { next: { command: next } } : {}) }),
            );
        } else {
            console.log(message);
            if (next) console.log('Next: ' + next);
        }
    } catch (error) {
        const failure =
            error instanceof AppError
                ? error
                : new AppError(
                      'app_failed',
                      'The operation failed. Check your files and Works connection.',
                  );
        const { code, message: hint, details, exitCode } = failure;
        if (json) console.log(JSON.stringify({ ok: false, error: { code, hint, details } }));
        else console.error(code + ': ' + hint);
        process.exitCode = exitCode;
    }
}
