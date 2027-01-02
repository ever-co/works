import {
    getApiService,
    type AnalyzeForLinkingResponse,
    type AnalyzeRepositoryResponseDto,
    type ImportWorkDto,
} from '../../services/api.service';
import { CommandRefusal } from '../../utils/script-command';
import { checkOrganization, loadOrganizations, readOwner } from './work-owner';
import type { GitProviderState } from './work-providers';

type SourceType = ImportWorkDto['sourceType'];

interface Finding {
    label: string;
    value: string;
}

/** What the import will do, before anything is created. */
export interface ImportPlan {
    sourceUrl: string;
    sourceType: SourceType;
    owner: string | undefined;
    organization: boolean;
    findings: Finding[];
    effect: string;
    /** False when the platform did not recognise the repository and the person has to decide. */
    isRecognised: boolean;
}

export interface PlanRequest {
    analysis: AnalyzeRepositoryResponseDto;
    gitProvider: GitProviderState;
    /** The organization or account named with `--owner`. */
    owner?: string;
    /** Nobody is there to decide about a repository that was not recognised. */
    isUnattended: boolean;
}

const KIND: Record<SourceType, string> = {
    data_repo: 'Data repository',
    awesome_readme: 'List in a README',
    works_config: 'Work settings in .works/works.yml',
    link_existing: 'Data repository',
};

const EFFECT: Record<SourceType, string> = {
    data_repo:
        'Its items, categories and tags are copied into new repositories. The repository itself does not change.',
    awesome_readme:
        'AI reads the list, adds to it and writes new repositories, which can cost credits. The repository itself does not change.',
    works_config: 'AI generates a Work from the settings in the file, which can cost credits.',
    link_existing: 'The Work uses this repository as it is. Nothing is copied.',
};

function fullName({ owner, repo }: { owner: string; repo: string }): string {
    return `${owner}/${repo}`;
}

function describeRepository(analysis: AnalyzeRepositoryResponseDto): Finding {
    let visibility = 'private';
    if (analysis.isPublic) {
        visibility = 'public';
    }
    return { label: 'Repository', value: `${fullName(analysis)} (${visibility})` };
}

function describeCounts(counts: { itemCount?: number; categoryCount?: number }): Finding[] {
    const findings: Finding[] = [];
    if (counts.itemCount !== undefined) {
        findings.push({ label: 'Items', value: String(counts.itemCount) });
    }
    if (counts.categoryCount !== undefined) {
        findings.push({ label: 'Categories', value: String(counts.categoryCount) });
    }
    return findings;
}

function isSameAccount(first: string | undefined, second: string | undefined): boolean {
    return first?.toLowerCase() === second?.toLowerCase();
}

/** The names were checked at the account of the source, so they say nothing about another one. */
function describeTakenNames(
    analysis: AnalyzeRepositoryResponseDto,
    owner: string | undefined,
): Finding[] {
    const taken = analysis.slugConflict?.conflictingRepos ?? [];
    const isKnown = taken.length > 0 && isSameAccount(analysis.owner, owner);
    if (!isKnown) {
        return [];
    }
    const value = `${taken.join(', ')}. The new repositories get a free name.`;
    return [{ label: 'Names already taken', value }];
}

function describeRelatedData({ relatedDataRepo }: AnalyzeRepositoryResponseDto): Finding[] {
    if (!relatedDataRepo) {
        return [];
    }
    const name = `${relatedDataRepo.owner}/${relatedDataRepo.name}`;
    return [{ label: 'Data beside it', value: `${name}. Add --link to use it as it is.` }];
}

function readSourceType(analysis: AnalyzeRepositoryResponseDto, isUnattended: boolean): SourceType {
    if (analysis.detectedType) {
        return analysis.detectedType;
    }
    if (!analysis.structure?.hasReadme) {
        throw new CommandRefusal(
            'operation_failed',
            `There is nothing to import in ${fullName(analysis)}: no data repository, no list in a README and no .works/works.yml.`,
        );
    }
    if (isUnattended) {
        throw new CommandRefusal(
            'operation_failed',
            `${fullName(analysis)} does not look like a list. To import its README all the same, run the command without --yes.`,
        );
    }
    return 'awesome_readme';
}

async function chooseDestination({ owner, gitProvider }: PlanRequest) {
    if (owner === undefined) {
        return checkOrganization(gitProvider.connectionInfo, {});
    }
    const organizations = await loadOrganizations(gitProvider);
    const named = readOwner(owner, gitProvider, organizations);
    return checkOrganization(gitProvider.connectionInfo, {
        owner: named,
        organization: Boolean(named),
    });
}

/** New repositories, filled from the source. */
export async function planCopy(request: PlanRequest): Promise<ImportPlan> {
    const { analysis, isUnattended } = request;
    const sourceType = readSourceType(analysis, isUnattended);
    const isRecognised = Boolean(analysis.detectedType);
    const { owner, organization } = await chooseDestination(request);

    let kind = KIND[sourceType];
    if (!isRecognised) {
        kind = 'Not recognised. Its README can be read as a list.';
    }
    const findings = [
        describeRepository(analysis),
        { label: 'Kind', value: kind },
        ...describeCounts(analysis.structure ?? {}),
        ...describeRelatedData(analysis),
        { label: 'New repositories', value: `under ${owner ?? 'your account'}` },
        ...describeTakenNames(analysis, owner),
    ];
    return {
        sourceUrl: analysis.sourceUrl,
        sourceType,
        owner,
        organization,
        findings,
        effect: EFFECT[sourceType],
        isRecognised,
    };
}

/** The data repository to link: the source itself, or the one that lies beside it. */
function findDataRepository(analysis: AnalyzeRepositoryResponseDto) {
    const { owner, repo, sourceUrl, relatedDataRepo } = analysis;
    if (relatedDataRepo) {
        const host = sourceUrl.slice(0, sourceUrl.lastIndexOf(`/${owner}/${repo}`));
        const url = `${host}/${relatedDataRepo.owner}/${relatedDataRepo.name}`;
        return { url, owner: relatedDataRepo.owner, repo: relatedDataRepo.name };
    }
    if (analysis.detectedType === 'data_repo') {
        return { url: sourceUrl, owner, repo };
    }
    throw new CommandRefusal(
        'operation_failed',
        `${fullName(analysis)} is not a data repository, so it cannot be linked. Leave out --link to import it into new repositories.`,
        { option: '--link' },
    );
}

function describeSibling(label: string, sibling: { exists: boolean; name: string | null }) {
    let value = 'none';
    if (sibling.exists && sibling.name) {
        value = sibling.name;
    }
    return { label, value };
}

function describeLink(name: string, link: AnalyzeForLinkingResponse): Finding[] {
    return [
        { label: 'Repository', value: name },
        { label: 'Kind', value: KIND.link_existing },
        ...describeCounts(link),
        describeSibling('README repository', link.relatedRepos.markdown),
        describeSibling('Website repository', link.relatedRepos.website),
    ];
}

/** The repository stays where it is and becomes the one of the Work. */
export async function planLink({ analysis, gitProvider }: PlanRequest): Promise<ImportPlan> {
    const repository = findDataRepository(analysis);
    const link = await getApiService().analyzeForLinking({
        sourceUrl: repository.url,
        gitProvider: gitProvider.id,
    });
    if (!link.canLink) {
        const reason = link.error ?? 'The API gave no reason.';
        throw new CommandRefusal(
            'operation_failed',
            `${fullName(repository)} cannot be linked. ${reason}`,
        );
    }
    const { owner, organization } = checkOrganization(gitProvider.connectionInfo, {
        owner: repository.owner,
        organization: true,
    });
    return {
        sourceUrl: repository.url,
        sourceType: 'link_existing',
        owner,
        organization,
        findings: describeLink(fullName(repository), link),
        effect: EFFECT.link_existing,
        isRecognised: true,
    };
}

/** A name to start from: the one in the settings file, or the one of the repository. */
export function suggestName(analysis: AnalyzeRepositoryResponseDto): string {
    if (analysis.worksConfig?.name) {
        return analysis.worksConfig.name;
    }
    const base = analysis.baseSlug ?? analysis.repo;
    return base
        .replace(/\.git$/, '')
        .replace(/-(data|website)$/, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (letter) => letter.toUpperCase())
        .trim();
}
