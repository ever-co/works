/**
 * Mirrors `ExportedProfile` in
 * `packages/agent/src/account-transfer/types.ts`. The onboarding answers
 * and account preferences are user-authored settings that must survive an
 * export/import round trip; every field is optional so pre-sweep payloads
 * still parse.
 */
export interface ExportedProfile {
    username: string;
    email: string;
    avatar?: string;
    onboarding?: {
        roles?: string[];
        teamSize?: string;
    };
    preferences?: {
        digestFrequency?: string;
        emailAgentAlerts?: boolean;
        emailTaskNotifications?: boolean;
        emailBudgetAlerts?: boolean;
        userResearchOptOut?: boolean;
    };
}

export interface AccountExportPayload {
    version: number;
    exportedAt: string;
    includesSecrets: boolean;
    data: {
        profile: ExportedProfile;
        works: any[];
        userPlugins: any[];
    };
}

export interface ImportConflict {
    slug: string;
    existingName: string;
    incomingName: string;
    /** Why the import cannot overwrite the existing Work; absent when it can. */
    notOverwritable?: 'other-owner' | 'several-works';
}

export interface ImportPreview {
    valid: boolean;
    errors: string[];
    version: number;
    includesSecrets: boolean;
    hasMaskedSecrets: boolean;
    profile: ExportedProfile;
    workCount: number;
    totalItemCount: number;
    userPluginCount: number;
    conflicts: ImportConflict[];
    missingPlugins: string[];
    /**
     * How many Agents, Skills and Tasks the file holds. Present only when a version 2 file
     * carries some, so every other preview reads exactly as before.
     */
    agentCount?: number;
    skillCount?: number;
    taskCount?: number;
    /**
     * How many of those Agents and Skills applying the file will skip. Present only when the
     * API could count them.
     */
    agentsSkipped?: number;
    skillsSkipped?: number;
    /** The data repositories applying the file will create. Present only when there is one. */
    repositoriesToCreate?: ImportRepositoryToCreate[];
    /** The Works whose content stays out until a Git account is connected. */
    worksWithoutGitAccount?: string[];
}

/** One data repository the import will create in the person's Git account. */
export interface ImportRepositoryToCreate {
    /** The Work's short name in the file. */
    slug: string;
    /** `account/name` of the repository. */
    repository: string;
    /** For a short name in use: the answer to that conflict that makes the import create it. */
    onStrategy?: 'overwrite' | 'rename';
}

export interface ConflictResolution {
    slug: string;
    strategy: 'skip' | 'overwrite' | 'rename';
    newSlug?: string;
}

export interface ImportResult {
    success: boolean;
    worksCreated: number;
    worksUpdated: number;
    worksSkipped: number;
    userPluginsImported: number;
    /** True when the payload's onboarding answers / preferences were applied. */
    profileImported?: boolean;
    /**
     * What the file's Agents, Skills and Tasks gave, present only when the file carries some.
     * A row that could not be imported is listed in `warnings`.
     */
    agentsImported?: number;
    agentsSkipped?: number;
    skillsImported?: number;
    skillsSkipped?: number;
    tasksImported?: number;
    tasksSkipped?: number;
    /** The data repositories the import created, as `owner/name`, when it created any. */
    createdRepositories?: string[];
    /** The Works whose content stayed in the file; `warnings` says why and what to do. */
    worksWithoutContent?: string[];
    errors: string[];
    warnings: string[];
}

export interface SyncStatus {
    configured: boolean;
    hasOAuth: boolean;
    repoOwner?: string;
    repoName?: string;
    lastPushAt?: string;
    lastPullAt?: string;
    lastSyncError?: string;
}
