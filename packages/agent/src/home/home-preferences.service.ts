import { Injectable } from '@nestjs/common';
import { keepHideableHomeBlocks, type HomePreferencesDto } from '@ever-works/contracts';
import { UserHomePreferenceRepository } from '../database/repositories/user-home-preference.repository';

/** Home (AW-19): the blocks one person has hidden. */
@Injectable()
export class HomePreferencesService {
    constructor(private readonly preferences: UserHomePreferenceRepository) {}

    async get(userId: string): Promise<HomePreferencesDto> {
        const stored = await this.preferences.findForUser(userId);
        return { hiddenBlocks: keepHideableHomeBlocks(stored?.hiddenBlocks) };
    }

    /** Replaces the whole set. Names nobody can hide are left out. */
    async setHiddenBlocks(userId: string, wanted: readonly string[]): Promise<HomePreferencesDto> {
        const hiddenBlocks = keepHideableHomeBlocks(wanted);
        await this.preferences.upsertForUser(userId, hiddenBlocks);
        return { hiddenBlocks };
    }
}
