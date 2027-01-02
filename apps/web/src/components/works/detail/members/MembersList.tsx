'use client';

import { useTranslations } from 'next-intl';
import { Work, WorkMember, WorkOwner } from '@/lib/api';
import { MemberRow } from './MemberRow';
import { canManageMembers } from '@/lib/permissions';

interface MembersListProps {
    work: Work;
    members: WorkMember[];
    owner: WorkOwner;
    /** The signed-in person: on their own row they can leave the Work. */
    currentUserId?: string;
    onMemberRemoved: (memberId: string) => void;
    onMemberUpdated: (member: WorkMember) => void;
}

export function MembersList({
    work,
    members,
    owner,
    currentUserId,
    onMemberRemoved,
    onMemberUpdated,
}: MembersListProps) {
    const t = useTranslations('dashboard.workDetail.members');

    const ownWorkNameFor = (member: WorkMember): string | undefined => {
        const isOwnRow = member.userId === currentUserId;
        if (!isOwnRow) return undefined;
        return work.name;
    };

    return (
        <div className="bg-surface dark:bg-surface-dark border border-border dark:border-border-dark rounded-lg overflow-hidden">
            <div className="divide-y divide-border dark:divide-border-dark">
                <div className="px-4 py-3 flex items-center gap-4 bg-surface-secondary dark:bg-surface-secondary-dark">
                    <div className="w-10 h-10 shrink-0 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium">
                        {owner.username.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                            <span
                                dir="auto"
                                className="min-w-0 font-medium text-text dark:text-text-dark [overflow-wrap:anywhere]"
                            >
                                {owner.username}
                            </span>
                            <span className="shrink-0 px-2 py-0.5 text-xs rounded-full bg-primary/10 text-primary">
                                {t('roles.owner')}
                            </span>
                        </div>
                        <p
                            dir="auto"
                            className="text-sm text-text-secondary dark:text-text-secondary-dark [overflow-wrap:anywhere]"
                        >
                            {owner.email}
                        </p>
                    </div>
                </div>

                {members.length === 0 ? (
                    <div className="px-4 py-8 text-center text-text-secondary dark:text-text-secondary-dark">
                        {t('noMembers')}
                    </div>
                ) : (
                    members.map((member) => (
                        <MemberRow
                            key={member.id}
                            workId={work.id}
                            member={member}
                            canManage={canManageMembers(work.userRole)}
                            ownWorkName={ownWorkNameFor(member)}
                            onRemoved={() => onMemberRemoved(member.id)}
                            onUpdated={onMemberUpdated}
                        />
                    ))
                )}
            </div>
        </div>
    );
}
