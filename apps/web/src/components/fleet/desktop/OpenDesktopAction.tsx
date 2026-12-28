'use client';

import { useTranslations } from 'next-intl';
import { Monitor } from 'lucide-react';
import { Tooltip } from '@/components/ui/tooltip';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import { readNodeConsents } from '../fleet-consents.shared';
import { consentGap, type FleetComputerActionProps, type FleetConsentGap } from '../registry';

const ACTION =
    'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium h-8 px-3 text-xs border border-border dark:border-border-dark text-text dark:text-text-dark';
const ACTION_READY = 'hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark';
const ACTION_REFUSED = 'opacity-50 cursor-not-allowed';

/**
 * The computer header's "Desktop" (FL-07): opens the computer's Desktop tab.
 * While the viewer may not see the screen, or the computer was not started for
 * live viewing, it stays disabled and says so in the words of that tab.
 */
export default function OpenDesktopAction({ node, allowed = true }: FleetComputerActionProps) {
    const t = useTranslations('fleet');

    const describeGap = (gap: FleetConsentGap): string => {
        if (gap.kind === 'kind-cannot') return t('computer.placeholder.kindCannot');
        if (gap.via === 'tray') {
            return t('consents.trayHint', {
                consent: t(`consents.${gap.consent}`),
                name: node.name,
            });
        }
        return t('computer.placeholder.consentMissing', {
            flag: `--${gap.consent}`,
            node: node.name,
            tab: t('computer.tabs.desktop'),
        });
    };

    const refusal = (): string | null => {
        if (!allowed) {
            return t('desktop.unavailable.permissionDenied.title', { name: node.name });
        }
        const gap = consentGap('attend', node, readNodeConsents(node));
        if (!gap) return null;
        return describeGap(gap);
    };

    const icon = <Monitor className="w-3.5 h-3.5" aria-hidden="true" />;
    const hint = refusal();
    if (hint === null) {
        return (
            <Link
                href={ROUTES.DASHBOARD_FLEET_COMPUTER(node.id, 'desktop')}
                className={cn(ACTION, ACTION_READY)}
                data-testid="fleet-computer-desktop"
                data-registered="fl-07"
            >
                {icon}
                {t('computer.header.desktop')}
            </Link>
        );
    }
    return (
        <Tooltip content={hint}>
            <button
                type="button"
                className={cn(ACTION, ACTION_REFUSED)}
                disabled
                data-testid="fleet-computer-desktop"
                data-registered="fl-07"
            >
                {icon}
                {t('computer.header.desktop')}
                <span className="sr-only">{`: ${hint}`}</span>
            </button>
        </Tooltip>
    );
}
