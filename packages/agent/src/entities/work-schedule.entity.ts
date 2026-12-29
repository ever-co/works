import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    OneToOne,
    ManyToOne,
    OneToMany,
    CreateDateColumn,
    UpdateDateColumn,
    JoinColumn,
    Index,
} from 'typeorm';
import type { ClassToObject, WorkScheduleCadence, ProvidersDto } from './types';
import { Work } from './work.entity';
import { User } from './user.entity';
import { WorkScheduleBillingMode, WorkScheduleStatus, GenerateStatusType } from './types';
import { TimestampColumn } from './_types';
import { UsageLedgerEntry } from './usage-ledger-entry.entity';

/** Why a Work's schedule is paused. NULL on a paused row: it was paused before this was recorded. */
export enum WorkSchedulePauseReason {
    /** Somebody paused it on purpose. */
    PERSON = 'person',
    /** Its runs failed as often in a row as `maxFailureBeforePause` allows. */
    FAILURES = 'failures',
    /** The plan no longer includes its cadence, or as many schedules as are on. */
    PLAN = 'plan',
    /** The settings of its last update could not be read from the Work's repository. */
    SOURCE = 'source',
}

@Index(['status', 'nextRunAt'])
@Index(['userId', 'status'])
@Index(['workId'], { unique: true })
@Entity({ name: 'work_schedules' })
export class WorkSchedule {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ unique: true })
    workId: string;

    @OneToOne(() => Work, (work) => work.schedule, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'workId' })
    work: ClassToObject<Work>;

    @Column()
    userId: string;

    @ManyToOne(() => User, (user) => user.workSchedules, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'userId' })
    user: ClassToObject<User>;

    @Column({ type: 'varchar', nullable: true })
    cadence?: WorkScheduleCadence | null;

    @Column({ type: 'varchar', default: WorkScheduleStatus.DISABLED })
    status: WorkScheduleStatus;

    @Column({ type: 'varchar', length: 32, nullable: true })
    pausedReason?: WorkSchedulePauseReason | null;

    @TimestampColumn({ nullable: true })
    pausedAt?: Date | null;

    @Column({ type: 'varchar', default: WorkScheduleBillingMode.SUBSCRIPTION })
    billingMode: WorkScheduleBillingMode;

    @TimestampColumn({ nullable: true })
    nextRunAt?: Date | null;

    @TimestampColumn({ nullable: true })
    lastRunAt?: Date | null;

    @Column({ type: 'varchar', nullable: true })
    lastRunStatus?: GenerateStatusType | null;

    @Column({ type: 'int', default: 0 })
    failureCount: number;

    @Column({ type: 'int', default: 3 })
    maxFailureBeforePause: number;

    @Column({ type: 'boolean', default: false })
    alwaysCreatePullRequest: boolean;

    @TimestampColumn({ nullable: true })
    scheduledFor?: Date | null;

    @Column({ type: 'simple-json', nullable: true })
    providerOverrides?: ProvidersDto | null;

    // EW-655 (Tenants & Organizations Phase 3) — Tier A scope FKs.
    // Both NULL until the owning user creates their first Organization
    // (Phase 6 lazy backfill). FK + index enforced at DB level by
    // migration 1779991006000-AddTenantIdAndOrganizationIdToTierA.
    // No @ManyToOne to avoid the entities import cycle that bit Phase 2 —
    // see user.entity.ts EW-654 comment.
    @Column({ type: 'uuid', nullable: true })
    tenantId?: string | null;

    @Column({ type: 'uuid', nullable: true })
    organizationId?: string | null;

    @OneToMany(() => UsageLedgerEntry, (entry) => entry.schedule)
    ledgerEntries?: ClassToObject<UsageLedgerEntry>[] | null;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;
}
