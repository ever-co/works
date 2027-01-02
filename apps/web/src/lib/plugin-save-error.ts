import { isLostAnswer } from './lost-answer';

/** The API's code when it cannot load the plugin. It has saved nothing then. */
const PLUGIN_LOAD_FAILED = 'PLUGIN_LOAD_FAILED';

/** A save the server refused or never answered. `code` is its reason, when it named one. */
export class PluginSaveError extends Error {
    readonly code?: string;
    /** Whether the values were saved is not known then. */
    readonly isLostAnswer: boolean;

    constructor(refusal: { error?: string; code?: string }) {
        super(refusal.error);
        this.name = 'PluginSaveError';
        this.code = refusal.code;
        this.isLostAnswer = isLostAnswer(refusal);
    }
}

export function isPluginLoadFailure(error: unknown): boolean {
    return error instanceof PluginSaveError && error.code === PLUGIN_LOAD_FAILED;
}
