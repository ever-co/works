import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { PortableDateColumn } from './_types';
import { User } from './user.entity';

/**
 * When a person first saw the notice about one version of a legal document.
 *
 * The new version applies to them a fixed time after that day, so the row is
 * written once and never changed: person, document and version are the key, and
 * a second report finds the first date.
 */
@Entity({ name: 'terms_notice_seen' })
export class TermsNoticeSeen {
    @PrimaryColumn({ type: 'uuid' })
    userId: string;

    /** Stable document id, `<document>:<product>`, e.g. `tos:ever-works`. */
    @PrimaryColumn({ type: 'varchar', length: 255 })
    documentId: string;

    @PrimaryColumn({ type: 'varchar', length: 64 })
    version: string;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'userId' })
    user?: User;

    @PortableDateColumn()
    firstSeenAt: Date;
}
