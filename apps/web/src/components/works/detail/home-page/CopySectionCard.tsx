'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { CopyEntryList } from './CopyEntryList';
import { CopyFields } from './CopyFields';
import { HOME_PAGE_SECTIONS, type HomePagePart } from './home-page-sections';
import type { CopyProblems, DraftSection } from './home-page-draft';

/** One section of the site's pages, or the name and description of the site. */
export function CopySectionCard({
    part,
    section,
    problems,
    isReadOnly,
    onChange,
}: {
    part: HomePagePart;
    section: DraftSection;
    problems: CopyProblems;
    isReadOnly: boolean;
    onChange: (section: DraftSection) => void;
}) {
    const t = useTranslations('dashboard.workDetail.homePage');
    const { fields, list } = HOME_PAGE_SECTIONS[part];
    const titleId = `home-page-${part}`;
    return (
        <section
            aria-labelledby={titleId}
            className={cn(
                'overflow-hidden rounded-lg border',
                'bg-card dark:bg-card-primary-dark/30',
                'border-card-border dark:border-border-secondary-dark',
            )}
        >
            <div className="border-b border-card-border px-4 py-3.5 @sm/main:px-5 dark:border-border-secondary-dark">
                <h3 id={titleId} className="text-sm font-semibold text-text dark:text-text-dark">
                    {t(`sections.${part}`)}
                </h3>
            </div>
            <div className="space-y-5 px-4 py-4 @sm/main:px-5">
                <CopyFields
                    fields={fields}
                    values={section.values}
                    path={part}
                    problems={problems}
                    isReadOnly={isReadOnly}
                    onChange={(values) => onChange({ ...section, values })}
                />
                {list && (
                    <CopyEntryList
                        list={list}
                        entries={section.entries}
                        path={`${part}.${list.name}`}
                        problems={problems}
                        isReadOnly={isReadOnly}
                        onChange={(entries) => onChange({ ...section, entries })}
                    />
                )}
            </div>
        </section>
    );
}
