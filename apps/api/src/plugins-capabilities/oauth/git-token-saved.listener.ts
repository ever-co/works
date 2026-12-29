import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PluginEvents } from '@ever-works/agent/plugins';
import type { PluginSettingsChangedPayload } from '@ever-works/plugin';
import { GitSignInNoticesService } from './git-sign-in-notices.service';

/** The setting a person saves a Git token in. */
const TOKEN_SETTING = 'accessToken';

/** The other way to sign in to a Git provider again, beside a new connection. */
@Injectable()
export class GitTokenSavedListener {
    constructor(private readonly gitSignInNotices: GitSignInNoticesService) {}

    @OnEvent(PluginEvents.SETTINGS_CHANGED)
    async onSettingsChanged(event: PluginSettingsChangedPayload): Promise<void> {
        const isOfOnePerson = event.scope === 'user' && Boolean(event.userId);
        if (isOfOnePerson && event.changedKeys.includes(TOKEN_SETTING)) {
            await this.gitSignInNotices.settle(event.userId, event.pluginId);
        }
    }
}
