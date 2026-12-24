/** The API's code when it cannot load the plugin. It has saved nothing then. */
const PLUGIN_LOAD_FAILED = 'PLUGIN_LOAD_FAILED';

/** A save the server refused. `code` is its reason, when it named one. */
export class PluginSaveError extends Error {
    readonly code?: string;

    constructor(refusal: { error?: string; code?: string }) {
        super(refusal.error);
        this.name = 'PluginSaveError';
        this.code = refusal.code;
    }
}

function isPluginLoadFailure(error: unknown): boolean {
    return error instanceof PluginSaveError && error.code === PLUGIN_LOAD_FAILED;
}

/** The text of `dashboard.plugins` that says why settings were not saved. */
export function saveFailureText(error: unknown): 'notSavedCouldNotLoad' | 'saveError' {
    if (isPluginLoadFailure(error)) return 'notSavedCouldNotLoad';
    return 'saveError';
}
