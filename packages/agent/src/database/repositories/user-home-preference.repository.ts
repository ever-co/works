import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserHomePreference } from '../../entities/user-home-preference.entity';

/** AW-19 — persistence for `user_home_preferences`: one row per person. */
@Injectable()
export class UserHomePreferenceRepository {
    constructor(
        @InjectRepository(UserHomePreference)
        private readonly repository: Repository<UserHomePreference>,
    ) {}

    async findForUser(userId: string): Promise<UserHomePreference | null> {
        return this.repository.findOne({ where: { userId } });
    }

    /** One statement, so two tabs saving for the first time cannot collide on the key. */
    async upsertForUser(userId: string, hiddenBlocks: string[]): Promise<void> {
        await this.repository.upsert({ userId, hiddenBlocks }, ['userId']);
    }
}
