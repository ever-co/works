import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { evaluateAcceptance, type RequiredDocument } from 'terms-acceptance';
import { TermsNoticeSeenRepository, UserRepository } from '@ever-works/agent/database';
import { TERMS_PRODUCT } from './terms-acceptance.corpus';
import { TermsAcceptanceService } from './terms-acceptance.service';
import {
    readTermsNoticeSettings,
    termsApplyFrom,
    type TermsNoticeSettings,
} from './terms-notice.settings';

const TERMS_DOCUMENT_ID = `tos:${TERMS_PRODUCT}`;

/** When a person first saw the notice, and from which day the new version applies to them. */
export interface TermsNoticeDates {
    /** ISO moment; null until the notice was on their screen. */
    firstSeenAt: string | null;
    /** Calendar day `YYYY-MM-DD`, counted from now while the notice was never seen. */
    appliesFrom: string | null;
}

/** A new version of the Terms that a signed-in person has not accepted. */
export interface PendingTermsDocument extends RequiredDocument, TermsNoticeDates {
    /** The page that says what changes. */
    changesUrl: string;
}

interface Announcement {
    document: RequiredDocument;
    settings: TermsNoticeSettings;
}

/**
 * The notice about new Terms of Service for people who already have an account.
 *
 * Off unless the operator announces a version (`TERMS_UPDATE_NOTICE_*`): the
 * corpus holds the Terms of our own hosted service, which a self-hosted
 * installation must never show to its people by itself.
 *
 * The notice blocks nothing. The new version applies to a person when they
 * accept it, or some time after they first saw the notice, so that first time
 * is recorded per person.
 */
@Injectable()
export class TermsNoticeService implements OnModuleInit {
    private readonly logger = new Logger(TermsNoticeService.name);

    constructor(
        private readonly termsAcceptance: TermsAcceptanceService,
        private readonly users: UserRepository,
        private readonly seenNotices: TermsNoticeSeenRepository,
    ) {}

    /** A wrong setting shows nobody anything, so the operator is told at start. */
    onModuleInit(): void {
        const { settings, problem } = readTermsNoticeSettings(process.env);
        if (problem) {
            this.logger.warn(`The notice about new Terms is off: ${problem}.`);
            return;
        }
        if (settings && !this.publishedDocument(settings.version)) {
            this.logger.warn(
                `The notice about new Terms is off: this build does not publish ${TERMS_DOCUMENT_ID}@${settings.version}.`,
            );
        }
    }

    /**
     * The announced document, when this person has an account under earlier Terms and has not
     * accepted it. Nothing from the day it applies to them: there is nothing left to announce.
     */
    async pendingFor(userId: string, locale?: string): Promise<PendingTermsDocument[]> {
        const announcement = this.currentAnnouncement(locale);
        if (!announcement) return [];
        if (!(await this.hasEarlierTerms(userId, announcement))) return [];

        const { document, settings } = announcement;
        const firstSeenAt = await this.seenNotices.firstSeenAt({
            userId,
            documentId: document.documentId,
            version: document.version,
        });
        const isInForce = firstSeenAt !== null && termsApplyFrom(firstSeenAt) <= utcToday();
        if (isInForce) return [];

        return [{ ...document, changesUrl: settings.changesUrl, ...noticeDates(firstSeenAt) }];
    }

    /**
     * Note that the notice was on the person's screen. The first time counts.
     *
     * Writes nothing while nothing is announced, and refuses any other document or version.
     */
    async markSeen(
        userId: string,
        shown: { documentId: string; version: string },
    ): Promise<TermsNoticeDates> {
        const announcement = this.currentAnnouncement();
        if (!announcement) return { firstSeenAt: null, appliesFrom: null };

        const { documentId, version } = announcement.document;
        const isAnnounced = shown.documentId === documentId && shown.version === version;
        if (!isAnnounced) {
            throw new BadRequestException('There is no notice about this document and version.');
        }
        return noticeDates(
            await this.seenNotices.markSeen({ userId, documentId, version }, new Date()),
        );
    }

    /**
     * What is announced today. The announced version has to be the one this build
     * publishes: an acceptance is recorded with the digest of that text.
     */
    private currentAnnouncement(locale?: string): Announcement | null {
        const { settings } = readTermsNoticeSettings(process.env);
        if (!settings) return null;

        if (utcToday() < settings.publishedOn) return null;

        const document = this.publishedDocument(settings.version, locale);
        return document ? { document, settings } : null;
    }

    /** In the person's language, or in English while that translation still is of another version. */
    private publishedDocument(version: string, locale?: string): RequiredDocument | null {
        const inTheirLanguage = this.termsAcceptance.getRequiredDocuments(locale);
        const inEnglish = this.termsAcceptance.getRequiredDocuments('en');
        const published = [...inTheirLanguage, ...inEnglish].find(
            (document) => document.documentId === TERMS_DOCUMENT_ID && document.version === version,
        );
        return published ?? null;
    }

    /**
     * Whether this person's account runs under earlier Terms.
     *
     * An account opened since the new version was published started with it, unless
     * an earlier version is what they accepted. A temporary account accepts the
     * Terms when it is saved.
     */
    private async hasEarlierTerms(
        userId: string,
        { document, settings }: Announcement,
    ): Promise<boolean> {
        const user = await this.users.findById(userId);
        if (!user || user.isAnonymous) return false;

        const history = await this.termsAcceptance.history(userId);
        const accepted = history.filter(({ documentId }) => documentId === document.documentId);
        const { current } = evaluateAcceptance([document], accepted, { onTextMismatch: 'ignore' });
        if (current.includes(document.documentId)) return false;

        const hasAcceptedEarlierVersion = accepted.length > 0;
        const openedBefore = user.createdAt < new Date(`${settings.publishedOn}T00:00:00.000Z`);
        return hasAcceptedEarlierVersion || openedBefore;
    }
}

/** Calendar day `YYYY-MM-DD`, like the days it is compared with. */
function utcToday(): string {
    return new Date().toISOString().slice(0, 10);
}

/** The dates of a notice. One that was never seen counts from now, the day it would be seen. */
function noticeDates(firstSeenAt: Date | null): TermsNoticeDates {
    return {
        firstSeenAt: firstSeenAt?.toISOString() ?? null,
        appliesFrom: termsApplyFrom(firstSeenAt ?? new Date()),
    };
}
