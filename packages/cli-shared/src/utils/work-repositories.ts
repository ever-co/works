import type { Work } from '../prompts/work-prompt.service';

/** Full names (`owner/name`) of the repositories a Work can have. */
export interface WorkRepositoryNames {
	data: string;
	markdown: string;
	website: string;
}

export interface KeptRepository {
	/** `owner/name`. */
	repository: string;
	reason: string;
}

export interface DeleteRepositoryAnswers {
	delete_data_repository: boolean;
	/** Not asked when the README is in the data repository. */
	delete_markdown_repository?: boolean;
	delete_website_repository: boolean;
}

export interface DeleteRepositoryQuestion {
	type: 'confirm';
	name: keyof DeleteRepositoryAnswers;
	message: string;
	default: boolean;
}

const KEPT_REASONS: Record<string, string> = {
	not_proven:
		"we can't confirm that it belongs to this Work alone, so it stays on GitHub, where you can delete it yourself",
	used_by_another_work: 'another Work uses it',
	platform_storage:
		"we can't confirm that it belongs to this Work alone, so it stays in the Ever Works GitHub organization; contact support to have it removed",
	not_confirmed: "we couldn't confirm that it was deleted from GitHub, so it may still be there"
};

/** The names the API uses: the recorded one, else the one made from the slug. */
export function workRepositoryNames(work: Work): WorkRepositoryNames {
	const fullName = (role: 'data' | 'work' | 'website', nameFromSlug: string): string => {
		const recorded = work.sourceRepository?.relatedRepositories?.[role];
		const owner = recorded?.owner || work.owner;
		const name = recorded?.repo || nameFromSlug;
		if (!owner) return name;
		return `${owner}/${name}`;
	};
	return {
		data: fullName('data', `${work.slug}-data`),
		markdown: fullName('work', work.slug),
		website: fullName('website', `${work.slug}-website`)
	};
}

/** Ever Works Git storage keeps the data and the README in one repository. */
export function holdsDataAndMarkdown(names: WorkRepositoryNames): boolean {
	return names.data.toLowerCase() === names.markdown.toLowerCase();
}

/**
 * The questions about the repositories of a Work. The API deletes a repository with the data and
 * the README for either flag, so that one gets a single question.
 */
export function deleteRepositoryQuestions(
	names: WorkRepositoryNames,
	deleteByDefault: boolean
): DeleteRepositoryQuestion[] {
	const question = (name: keyof DeleteRepositoryAnswers, message: string): DeleteRepositoryQuestion => ({
		type: 'confirm',
		name,
		message,
		default: deleteByDefault
	});
	const website = question('delete_website_repository', 'Delete website repository?');

	if (holdsDataAndMarkdown(names)) {
		const message = `Delete repository ${names.data}? It holds both the data and the markdown.`;
		return [question('delete_data_repository', message), website];
	}
	return [
		question('delete_data_repository', 'Delete data repository?'),
		question('delete_markdown_repository', 'Delete markdown repository?'),
		website
	];
}

/** One line per repository the API kept although its deletion was asked for. */
export function describeKeptRepositories(kept: readonly KeptRepository[] | undefined): string[] {
	if (!kept) return [];
	return kept.map(({ repository, reason }) => {
		const words = KEPT_REASONS[reason];
		if (!words) return repository;
		return `${repository}: ${words}`;
	});
}

/** The repositories the person chose to keep, without those the API has already reported on. */
export function repositoriesNotChosen(
	names: WorkRepositoryNames,
	answers: DeleteRepositoryAnswers,
	reported: readonly string[]
): string[] {
	const notChosen: string[] = [];
	if (!answers.delete_data_repository) notChosen.push(names.data);
	const asksForMarkdown = !holdsDataAndMarkdown(names);
	if (asksForMarkdown && !answers.delete_markdown_repository) notChosen.push(names.markdown);
	if (!answers.delete_website_repository) notChosen.push(names.website);

	const reportedNames = new Set(reported.map((name) => name.toLowerCase()));
	return notChosen.filter((name) => !reportedNames.has(name.toLowerCase()));
}
