'use client';

import { useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';

/** Example prompts per kind, under `dashboard.newPage.examples`. A picked chip writes the first one into the box. */
const EXAMPLES_BY_KIND = {
    mission: [
        'mission.aiCodingAssistants',
        'mission.climateTech',
        'mission.mcpServers',
        'mission.observability',
        'mission.eslintRules',
    ],
    idea: [
        'idea.aiCodingAgents',
        'idea.reactState',
        'idea.mcpDirectory',
        'idea.sdkKnowledgeBase',
        'idea.indieGameBlog',
    ],
    agent: [
        'agent.safetyPapers',
        'agent.directoryEditor',
        'agent.releaseNotes',
        'agent.pullRequestTriage',
    ],
    task: ['task.missionBacklog', 'task.weeklyRefresh', 'task.launchChecklist', 'task.pricingSync'],
    website: [
        'website.designStudio',
        'website.saasMarketing',
        'website.photographer',
        'website.dentist',
        'website.nonProfit',
    ],
    'landing-page': [
        'landing-page.waitlist',
        'landing-page.earbuds',
        'landing-page.pricingBenchmark',
        'landing-page.webinar',
        'landing-page.comparison',
    ],
    blog: [
        'blog.indieGames',
        'blog.engineering',
        'blog.aiResearch',
        'blog.founderJournal',
        'blog.recipes',
    ],
    directory: [
        'directory.codingAssistants',
        'directory.agentSkills',
        'directory.remoteCompanies',
        'directory.climateTech',
        'directory.mcpServers',
    ],
    'awesome-repo': [
        'awesome-repo.reactState',
        'awesome-repo.eslintRules',
        'awesome-repo.selfHostable',
        'awesome-repo.agentFrameworks',
        'awesome-repo.designResources',
    ],
    'knowledge-base': [
        'knowledge-base.helpCentre',
        'knowledge-base.sdk',
        'knowledge-base.smartThermostat',
        'knowledge-base.remoteTeam',
    ],
    repo: ['repo.platform', 'repo.directoryTemplate', 'repo.service', 'repo.anyRepository'],
    app: ['app.ownCopy', 'app.scheduling', 'app.analytics'],
    company: ['company.consultancy', 'company.productLines', 'company.research', 'company.billing'],
    store: ['store.ceramics', 'store.coffee', 'store.refurbishedLaptops', 'store.bakery'],
} as const;

export type PromptExampleKind = keyof typeof EXAMPLES_BY_KIND;
type PromptExampleKey = (typeof EXAMPLES_BY_KIND)[PromptExampleKind][number];

/** The examples a composer types out for `kind`, and the prompt a picked chip writes into it. */
export function usePromptExamples(kind: PromptExampleKind) {
    const t = useTranslations('dashboard.newPage');

    // The composer restarts its typing animation whenever this list changes, so it is kept stable.
    const placeholderExamples = useMemo(() => {
        const keys: readonly PromptExampleKey[] = EXAMPLES_BY_KIND[kind];
        return keys.map((key) => t('exampleHint', { example: t(`examples.${key}`) }));
    }, [kind, t]);

    const promptFor = useCallback(
        (picked: PromptExampleKind) => t(`examples.${EXAMPLES_BY_KIND[picked][0]}`),
        [t],
    );

    return { placeholderExamples, promptFor };
}
