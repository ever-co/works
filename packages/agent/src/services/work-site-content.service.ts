import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    WORK_SITE_CONTENT_ERROR_CODES,
    type SaveWorkSiteContentRequest,
    type SaveWorkSiteContentResponse,
    type WorkSiteContentErrorCode,
    type WorkSiteContentResponse,
} from '@ever-works/contracts/api';
import {
    DataGeneratorService,
    PullRequestWithheldError,
    type StoredSiteContent,
} from '../generators/data-generator/data-generator.service';
import { UnreadableSiteContentError } from '../generators/data-generator/data-repository';
import {
    isSiteContentProfile,
    resolveGenerationProfile,
    type SiteContentProfile,
} from '../generators/site-content/generation-profile';
import {
    editSiteContent,
    InvalidSiteContentError,
    readEditableSiteContent,
    siteContentVersion,
    type SiteContentPart,
} from '../generators/site-content/site-content.edit';
import type { Work } from '../entities/work.entity';
import type { User } from '../entities/user.entity';
import { UserRepository } from '../database/repositories/user.repository';
import { WorkOwnershipService } from './work-ownership.service';

/** A saved copy, and what the caller needs to say about it. */
export interface SavedWorkSiteContent {
    response: SaveWorkSiteContentResponse;
    changedParts: SiteContentPart[];
    /** The commit on the main branch of the data repository; null when nothing was published. */
    commit: string | null;
}

type RefusedException = new (response: object) => Error;

function refusal(
    Exception: RefusedException,
    code: WorkSiteContentErrorCode,
    message: string,
    details: Record<string, string> = {},
): Error {
    return new Exception({ status: 'error', code, message, ...details });
}

/** The home page copy of a blog, website, landing page or knowledge base, read and saved by a person. */
@Injectable()
export class WorkSiteContentService {
    constructor(
        private readonly dataGenerator: DataGeneratorService,
        private readonly ownershipService: WorkOwnershipService,
        private readonly userRepository: UserRepository,
    ) {}

    async getSiteContent(workId: string, userId: string): Promise<WorkSiteContentResponse> {
        const { work } = await this.ownershipService.ensureCanView(workId, userId);
        const kind = this.kindOf(work);
        const user = await this.ensureUser(userId);

        const stored = await this.readStored(work, user);
        if (!stored) {
            return { status: 'success', kind, content: null, version: null };
        }
        return {
            status: 'success',
            kind,
            content: readEditableSiteContent(stored.content, kind),
            version: siteContentVersion(stored.source),
        };
    }

    async saveSiteContent(
        workId: string,
        userId: string,
        request: SaveWorkSiteContentRequest,
    ): Promise<SavedWorkSiteContent> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const kind = this.kindOf(work);
        const user = await this.ensureUser(userId);

        const edit = (stored: StoredSiteContent | null) => {
            if (!stored) {
                throw this.notGenerated();
            }
            if (siteContentVersion(stored.source) !== request.version) {
                throw refusal(
                    ConflictException,
                    WORK_SITE_CONTENT_ERROR_CODES.CHANGED_MEANWHILE,
                    'The home page copy was changed after you opened it. Read it again, then make your change on top of it.',
                );
            }
            return editSiteContent(stored.content, request.content, kind);
        };

        try {
            const saved = await this.dataGenerator.changeSiteContent(work, user, edit, {
                propose: request.createPullRequest === true,
            });
            return {
                response: {
                    status: 'success',
                    kind,
                    content: readEditableSiteContent(saved.content, kind),
                    version: siteContentVersion(saved.source),
                    changed: saved.changed.length > 0,
                    pullRequest: saved.pullRequest,
                },
                changedParts: saved.changed,
                commit: saved.commit,
            };
        } catch (error) {
            if (await this.dataGenerator.isDataRepositoryAbsent(work, error)) {
                throw this.notGenerated();
            }
            throw this.asRefusal(error);
        }
    }

    /** Only these kinds have a home page of their own: for any other Work the resource is not there. */
    private kindOf(work: Work): SiteContentProfile {
        const profile = resolveGenerationProfile(work.kind);
        if (!isSiteContentProfile(profile)) {
            throw new NotFoundException({
                status: 'error',
                message: 'This Work has no home page copy of its own.',
            });
        }
        return profile;
    }

    private async ensureUser(userId: string): Promise<User> {
        const user = await this.userRepository.findById(userId);
        if (!user) {
            throw new NotFoundException(`User not found: ${userId}`);
        }
        return user;
    }

    /** The stored copy, or null before the first run: until then there may be no repository either. */
    private async readStored(work: Work, user: User): Promise<StoredSiteContent | null> {
        try {
            return await this.dataGenerator.getSiteContent(work, user);
        } catch (error) {
            if (await this.dataGenerator.isDataRepositoryAbsent(work, error)) {
                return null;
            }
            throw this.asRefusal(error);
        }
    }

    private notGenerated(): Error {
        return refusal(
            ConflictException,
            WORK_SITE_CONTENT_ERROR_CODES.NOT_GENERATED,
            'There is no home page copy yet. Generate the site first, then edit it here.',
        );
    }

    private asRefusal(error: unknown): unknown {
        if (error instanceof InvalidSiteContentError) {
            return refusal(
                BadRequestException,
                WORK_SITE_CONTENT_ERROR_CODES.INVALID,
                error.message,
                { field: error.field },
            );
        }
        if (error instanceof UnreadableSiteContentError) {
            return refusal(
                UnprocessableEntityException,
                WORK_SITE_CONTENT_ERROR_CODES.UNREADABLE,
                error.message,
            );
        }
        if (error instanceof PullRequestWithheldError) {
            return refusal(
                ConflictException,
                WORK_SITE_CONTENT_ERROR_CODES.PULL_REQUEST_WITHHELD,
                error.message,
                { branch: error.branch },
            );
        }
        return error;
    }
}
