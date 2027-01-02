import { toast } from 'sonner';

const NOTICE_ID = 'workspace-switch';

/** The page waits up to five seconds for its saves and then loads; the usual four are too short. */
const NOTICE_MS = 10_000;

export function showWorkspaceSwitch(message: string): void {
    toast.info(message, { id: NOTICE_ID, duration: NOTICE_MS });
}

/** Takes the place of the notice, so that the page never says both. */
export function showWorkspaceSwitchFailed(message: string): void {
    toast.error(message, { id: NOTICE_ID });
}
