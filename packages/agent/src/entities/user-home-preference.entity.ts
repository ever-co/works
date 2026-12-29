import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';

/**
 * AW-19 — which blocks of Home one person has hidden.
 *
 * One row per person, so the choice follows them across devices and
 * Organizations. A row exists only once they have changed something: no row
 * reads as the default, every block shown.
 */
@Entity({ name: 'user_home_preferences' })
export class UserHomePreference {
    @PrimaryColumn({ type: 'uuid' })
    userId: string;

    @OneToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'userId' })
    user?: User;

    /** Block ids; NULL and `[]` both mean that every block is shown. */
    @Column({ type: 'simple-json', nullable: true })
    hiddenBlocks?: string[] | null;

    @UpdateDateColumn()
    updatedAt: Date;
}
