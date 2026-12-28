import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { buildDecisionsHref } from '@/lib/api/inbox.shared';
import { ROUTES } from '@/lib/constants';
import { TRUST_LADDER_ANCHOR } from './safety-anchors';

/** What the platform holds agents to whatever they are told, each with the place that proves it. */
const GUARANTEES = [
    { key: 'caps', place: 'settings.tabs.usageCredits', href: ROUTES.DASHBOARD_USAGE },
    { key: 'rungs', place: 'settings.safety.ladder.title', href: `#${TRUST_LADDER_ANCHOR}` },
    { key: 'decisions', place: 'inbox.tabs.decisions', href: buildDecisionsHref({ tab: 'open' }) },
    { key: 'pause', place: 'sidebar.navigation.agents', href: ROUTES.DASHBOARD_AGENTS },
    {
        key: 'secrets',
        place: 'settings.tabs.connections',
        href: `${ROUTES.DASHBOARD_SETTINGS}/connections`,
    },
] as const;

const LINK_STYLE =
    'shrink-0 text-sm text-text-muted underline underline-offset-2 hover:text-text dark:text-text-muted-dark dark:hover:text-text-dark';

export function SafetyGuarantees() {
    const t = useTranslations('dashboard');

    return (
        <section aria-labelledby="safety-guarantees" className="space-y-3">
            <h3
                id="safety-guarantees"
                className="text-base font-semibold text-text dark:text-text-dark"
            >
                {t('settings.safety.guarantees.title')}
            </h3>
            <ol className="divide-y divide-border rounded-lg border border-border dark:divide-border-dark dark:border-border-dark">
                {GUARANTEES.map(({ key, place, href }) => (
                    <li
                        key={key}
                        className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
                    >
                        <p className="min-w-0 flex-1 basis-64 text-sm text-text dark:text-text-dark">
                            {t(`settings.safety.guarantees.${key}`)}
                        </p>
                        <EvidenceLink
                            href={href}
                            text={t('settings.safety.guarantees.showMe')}
                            place={t(place)}
                        />
                    </li>
                ))}
            </ol>
        </section>
    );
}

function EvidenceLink({ href, text, place }: { href: string; text: string; place: string }) {
    const label = `${text}: ${place}`;
    if (href.startsWith('#')) {
        return (
            <a href={href} aria-label={label} className={LINK_STYLE}>
                {text}
            </a>
        );
    }
    return (
        <Link href={href} aria-label={label} className={LINK_STYLE}>
            {text}
        </Link>
    );
}
