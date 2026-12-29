import { ServiceUnavailableException } from '@nestjs/common';

/** Answered with a failed set-up, so a client can word it in the person's language. */
export const AGENT_TEMPLATE_SETUP_FAILED_CODE = 'agent_template_setup_failed';

/** The Agent a failed set-up could not take away again. */
export interface AgentLeftBySetup {
    id: string;
    name: string;
    /** `false`: archiving it failed as well, so it is still in the list as a draft. */
    archived: boolean;
}

function setupFailedMessage(left: AgentLeftBySetup | null): string {
    if (!left) return 'The Agent could not be set up. Nothing was created. Try again.';
    const place = left.archived ? 'in the archive' : 'in the list as a draft';
    return `The Agent could not be set up completely. "${left.name}" is still ${place}. Delete it there, then try again.`;
}

/**
 * An Agent from a template was created, but its limits, its instructions or its
 * activation failed. The Agent is gone again, unless `agentLeft` names it.
 */
export class AgentTemplateSetupFailedError extends ServiceUnavailableException {
    constructor(
        public readonly agentLeft: AgentLeftBySetup | null,
        cause: unknown,
    ) {
        super(
            {
                statusCode: 503,
                code: AGENT_TEMPLATE_SETUP_FAILED_CODE,
                message: setupFailedMessage(agentLeft),
                agentLeft,
            },
            { cause },
        );
    }
}
