import { webAddress } from '../../services/web-address';
import { plainText } from '../../utils/plain-text';
import { refusedStatus, toRefusal } from '../../utils/platform-command';
import { CommandRefusal } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { findWork } from '../work/works';
import type { Idea } from './ideas';

interface PluginOffer {
    pluginId: string;
    name: string;
    alwaysOn: boolean;
    /** What the person still has to give it, or null when it is ready. */
    setup: 'key' | 'account' | null;
}

interface TargetWork {
    id: string;
    name: string;
    slug: string;
}

/** What an Idea can be built into. */
interface BuildOffer {
    kinds: string[];
    suggestedKind: string | null;
    /** What the last build was asked for. */
    buildKind: string | null;
    buildPluginIds: string[] | null;
    targetWorkId: string | null;
    plugins: PluginOffer[];
    works: TargetWork[];
    /** False when the platform would only queue the build and nobody would run it. */
    automaticBuilds: boolean;
}

export interface BuildPlan {
    idea: Idea;
    /** The kind of the new Work, or null when a Work is improved. */
    kind: string | null;
    /** The Work that is improved, or null for a new one. */
    target: TargetWork | null;
    plugins: PluginOffer[];
    /** Recommended, and left out because they are not set up. */
    missingPlugins: PluginOffer[];
    /** Recommended and ready, but the last build went without them. */
    skippedPlugins: PluginOffer[];
}

export interface BuildChoices {
    kind?: string;
    into?: string;
}

const DEFAULT_KIND = 'website';

/**
 * The Work the Idea was written for. The offer holds only the last changed Works, so one that is
 * missing there is looked up. A new Work is never made in its place without a word.
 */
async function findIntendedWork({ works, targetWorkId }: BuildOffer): Promise<TargetWork | null> {
    if (!targetWorkId) {
        return null;
    }
    const offered = works.find(({ id }) => id === targetWorkId);
    if (offered) {
        return offered;
    }
    try {
        return await findWork(targetWorkId);
    } catch (error) {
        if (refusedStatus(error) === null) throw error;
        throw toRefusal(
            error,
            'You cannot open the Work this Idea was written for. Choose another one with --into, or a new one with --kind.',
        );
    }
}

async function chooseTarget(
    offer: BuildOffer,
    into: string | undefined,
): Promise<TargetWork | null> {
    let work: TargetWork | null;
    if (into === undefined) {
        work = await findIntendedWork(offer);
    } else {
        work = await findWork(into);
    }
    if (!work) {
        return null;
    }
    const { id, name, slug } = work;
    return { id, name, slug };
}

function chooseKind(offer: BuildOffer, kind: string | undefined): string {
    if (kind === undefined) {
        return offer.buildKind ?? offer.suggestedKind ?? DEFAULT_KIND;
    }
    const wanted = kind.trim().toLowerCase();
    if (!offer.kinds.includes(wanted)) {
        throw new CommandRefusal('invalid', `--kind must be one of ${offer.kinds.join(', ')}.`, {
            option: '--kind',
        });
    }
    return wanted;
}

type PluginChoice = Pick<BuildPlan, 'plugins' | 'missingPlugins' | 'skippedPlugins'>;

/** Every recommended plugin that is ready, except the ones left out of the last build. */
function choosePlugins({ plugins, buildPluginIds }: BuildOffer): PluginChoice {
    const isSkipped = ({ pluginId, alwaysOn }: PluginOffer): boolean => {
        const wasLeftOut = buildPluginIds !== null && !buildPluginIds.includes(pluginId);
        return wasLeftOut && !alwaysOn;
    };
    const ready = plugins.filter(({ setup }) => setup === null);
    return {
        plugins: ready.filter((plugin) => !isSkipped(plugin)),
        missingPlugins: plugins.filter(({ setup }) => setup !== null),
        skippedPlugins: ready.filter(isSkipped),
    };
}

/** The web app has a form for the same Idea, so the person is not stuck here. */
async function refuseUnattended(idea: Idea, kind: string): Promise<never> {
    const refusal = new CommandRefusal(
        'operation_failed',
        'Ideas are not built by themselves here, so nothing was started.',
        { ideaId: idea.id, automaticBuilds: false },
    );
    const form = await webAddress(`/works/new?proposal=${idea.id}&kind=${kind}`);
    throw toRefusal(refusal, `Create the Work from this Idea at ${form}`);
}

/** What a build of this Idea would do, checked before anybody is asked. */
export async function planBuild(idea: Idea, choices: BuildChoices): Promise<BuildPlan> {
    if (choices.kind !== undefined && choices.into !== undefined) {
        throw new CommandRefusal('invalid', 'Use --kind for a new Work or --into, not both.', {
            option: '--into',
        });
    }
    const offer = await fleetRequest<BuildOffer>({
        method: 'GET',
        path: `/me/work-proposals/${idea.id}/build-options`,
    });
    const plan: BuildPlan = {
        idea,
        kind: null,
        target: null,
        ...choosePlugins(offer),
    };
    if (choices.kind === undefined) {
        plan.target = await chooseTarget(offer, choices.into);
    }
    if (plan.target) {
        return plan;
    }
    plan.kind = chooseKind(offer, choices.kind);
    if (!offer.automaticBuilds) {
        return refuseUnattended(idea, plan.kind);
    }
    return plan;
}

function describeSetup({ name, setup }: PluginOffer): string {
    if (setup === 'account') {
        return `${plainText(name)} (needs a connected account)`;
    }
    return `${plainText(name)} (needs a key)`;
}

function namesOf(plugins: PluginOffer[]): string {
    return plugins.map(({ name }) => plainText(name)).join(', ');
}

/** The plan in lines a person agrees to. */
export async function describePlan(plan: BuildPlan): Promise<string[]> {
    const lines = [`Idea: ${plainText(plan.idea.title)}`];
    if (plan.target) {
        lines.push(`Improves the Work: ${plainText(plan.target.name)}`);
    } else {
        lines.push(`Creates a new Work: ${plan.kind}`);
    }
    if (plan.plugins.length > 0) {
        lines.push(`With: ${namesOf(plan.plugins)}`);
    }
    if (plan.missingPlugins.length > 0) {
        const names = plan.missingPlugins.map(describeSetup).join(', ');
        lines.push(`Without: ${names}. Set up at ${await webAddress('/settings/plugins')}`);
    }
    if (plan.skippedPlugins.length > 0) {
        const names = namesOf(plan.skippedPlugins);
        const page = await webAddress(`/ideas/${plan.idea.id}`);
        lines.push(`Without, like the last build: ${names}. Choose again at ${page}`);
    }
    return lines;
}
