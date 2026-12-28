'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { changeOrgMemberRoleAction } from '@/app/actions/dashboard/org-members';
import { Select } from '@/components/ui/select';
import type { OrgMember, OrgMemberRole } from '@/lib/api/org-members';

interface OrganizationMemberRoleProps {
    organizationId: string;
    member: OrgMember;
    /** Only the workspace owner changes roles; everybody else reads them. */
    canChange: boolean;
    onChanged: (role: OrgMemberRole) => void;
}

function roleOf(member: OrgMember): OrgMemberRole {
    if (member.role === 'admin') return 'admin';
    return 'member';
}

/** The role of one member: a choice for the workspace owner, a label for everybody else. */
export function OrganizationMemberRole({
    organizationId,
    member,
    canChange,
    onChanged,
}: OrganizationMemberRoleProps) {
    const t = useTranslations('organizations.settings.members');
    const [roleBeingSaved, setRoleBeingSaved] = useState<OrgMemberRole | null>(null);
    const currentRole = roleOf(member);
    const isSaving = roleBeingSaved !== null;

    if (!canChange) {
        return (
            <span className="text-xs text-text-secondary dark:text-text-secondary-dark">
                {t(`roles.${currentRole}`)}
            </span>
        );
    }

    const name = member.username ?? member.email ?? member.userId;

    const change = async (role: OrgMemberRole) => {
        if (role === currentRole) return;
        setRoleBeingSaved(role);
        try {
            const result = await changeOrgMemberRoleAction(organizationId, member.userId, role);
            if (result.status === 'error') {
                toast.error(t(`errors.${result.code}`));
                return;
            }
            onChanged(result.role);
            toast.success(t('roleSaved', { name, role: t(`roles.${result.role}`) }));
        } catch {
            toast.error(t('errors.roleFailed'));
        } finally {
            setRoleBeingSaved(null);
        }
    };

    return (
        <Select
            value={roleBeingSaved ?? currentRole}
            onValueChange={(value) => void change(value as OrgMemberRole)}
            disabled={isSaving}
            size="xs"
            className="w-32"
            aria-label={t('roleOf', { name })}
            data-testid={`org-member-role-${member.userId}`}
        >
            <option value="member">{t('roles.member')}</option>
            <option value="admin">{t('roles.admin')}</option>
        </Select>
    );
}
