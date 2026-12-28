import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, MoreThan, Not, type FindOptionsWhere } from 'typeorm';
import { AuthSession } from '@ever-works/agent/entities';
import type { AccountSessionDto, AccountSessionListDto } from '../dto/account-session.dto';
import { describeUserAgent } from '../utils/describe-user-agent';
import { EverIdSessionService } from './ever-id-session.service';

const MAX_LISTED_SESSIONS = 100;

/**
 * The places one person is signed in: see them, end one, end all but this one.
 * Every query names the person, so somebody else's session is never found.
 */
@Injectable()
export class AccountSessionsService {
    constructor(
        @InjectDataSource() private readonly dataSource: DataSource,
        private readonly sessionLookup: EverIdSessionService,
    ) {}

    async list(userId: string, headers: Headers): Promise<AccountSessionListDto> {
        const currentId = await this.currentSessionId(headers);
        const [rows, total] = await this.repository().findAndCount({
            where: openSessionsOf(userId),
            order: { updatedAt: 'DESC' },
            take: MAX_LISTED_SESSIONS,
        });
        const items = rows.map((row) => toAccountSession(row, currentId));
        const current = items.filter((item) => item.current);
        const others = items.filter((item) => !item.current);
        return { items: [...current, ...others], total };
    }

    async end(userId: string, sessionId: string): Promise<void> {
        const result = await this.repository().delete({
            ...openSessionsOf(userId),
            id: sessionId,
        });
        if (!result.affected) {
            throw new NotFoundException('This session is not open anymore.');
        }
    }

    async endOthers(userId: string, headers: Headers): Promise<number> {
        const currentId = await this.currentSessionId(headers);
        if (!currentId) {
            throw new ConflictException(
                'The current session is not known, so nothing was signed out.',
            );
        }
        const result = await this.repository().delete({
            ...openSessionsOf(userId),
            id: Not(currentId),
        });
        return result.affected ?? 0;
    }

    private async currentSessionId(headers: Headers): Promise<string | null> {
        const session = await this.sessionLookup.currentSession(headers);
        return session?.id ?? null;
    }

    private repository() {
        return this.dataSource.getRepository(AuthSession);
    }
}

/** An expired session signs nobody in, so it is neither listed nor counted as signed out. */
function openSessionsOf(userId: string): FindOptionsWhere<AuthSession> {
    return { userId, expiresAt: MoreThan(new Date()) };
}

function toAccountSession(row: AuthSession, currentId: string | null): AccountSessionDto {
    const { browser, system } = describeUserAgent(row.userAgent);
    return {
        id: row.id,
        browser,
        system,
        signedInAt: row.createdAt,
        lastUsedAt: row.updatedAt,
        current: row.id === currentId,
    };
}
