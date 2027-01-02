import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TermsNoticeSeen } from '../../entities/terms-notice-seen.entity';

export type TermsNoticeKey = Pick<TermsNoticeSeen, 'userId' | 'documentId' | 'version'>;

/** Persistence for `terms_notice_seen`: the first time a person saw the notice about a version. */
@Injectable()
export class TermsNoticeSeenRepository {
    constructor(
        @InjectRepository(TermsNoticeSeen)
        private readonly repository: Repository<TermsNoticeSeen>,
    ) {}

    async firstSeenAt({ userId, documentId, version }: TermsNoticeKey): Promise<Date | null> {
        const row = await this.repository.findOne({ where: { userId, documentId, version } });
        return row?.firstSeenAt ?? null;
    }

    /**
     * Note that the notice was seen, and answer the date on file.
     *
     * The key decides who was first, so a second tab neither fails nor moves the date.
     */
    async markSeen(key: TermsNoticeKey, seenAt: Date): Promise<Date> {
        const { userId, documentId, version } = key;
        await this.repository
            .createQueryBuilder()
            .insert()
            .values({ userId, documentId, version, firstSeenAt: seenAt })
            .orIgnore()
            .execute();
        const row = await this.repository.findOneOrFail({ where: { userId, documentId, version } });
        return row.firstSeenAt;
    }
}
