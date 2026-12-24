import type { Work } from '../prompts/work-prompt.service';

/** Full names (`owner/name`) of the repositories of a Work, `null` for one its kind does not have. */
export interface WorkRepositoryNames {
	data: string | null;
	markdown: string | null;
	website: string | null;
}

export interface KeptRepository {
	/** `owner/name`. */
	repository: string;
	reason: string;
}

/** An answer is missing when the Work has no such repository, or the README is in the data repository. */
export interface DeleteRepositoryAnswers {
	delete_data_repository?: boolean;
	delete_markdown_repository?: boolean;
	delete_website_repository?: boolean;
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
	not_confirmed: "we couldn't confirm that it was deleted from GitHub, so it may still be there",
	recorded_under_another_name:
		'this Work recorded it as its website under another account or name than the one it uses now; you can delete it on GitHub yourself'
};

/**
 * The names the API answers. An older API sends none: then the recorded one, else the one made from
 * the slug, which is wrong for a README and a website in another account than the data.
 */
export function workRepositoryNames(work: Work): WorkRepositoryNames {
	if (work.repositoryNames) return work.repositoryNames;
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
	if (!names.data || !names.markdown) return false;
	return names.data.toLowerCase() === names.markdown.toLowerCase();
}

/** `data repository acme/recipes`, without a name that is not certain. */
export function repositoryWords(kind: string, name: string | null, isNameCertain: boolean): string {
	if (!name || !isNameCertain) return `${kind} repository`;
	return `${kind} repository ${name}`;
}

/**
 * The questions about the repositories of a Work. The API deletes a repository with the data and
 * the README for either flag, so that one gets a single question. `areNamesCertain` is for names
 * the API answered: a guessed one could name another repository than the one that is deleted.
 */
export function deleteRepositoryQuestions(
	names: WorkRepositoryNames,
	deleteByDefault: boolean,
	areNamesCertain = false
): DeleteRepositoryQuestion[] {
	const question = (name: keyof DeleteRepositoryAnswers, message: string): DeleteRepositoryQuestion => ({
		type: 'confirm',
		name,
		message,
		default: deleteByDefault
	});
	const questions: DeleteRepositoryQuestion[] = [];

	if (holdsDataAndMarkdown(names)) {
		const message = `Delete repository ${names.data}? It holds both the data and the markdown.`;
		questions.push(question('delete_data_repository', message));
	} else {
		if (names.data) {
			const words = repositoryWords('data', names.data, areNamesCertain);
			questions.push(question('delete_data_repository', `Delete ${words}?`));
		}
		if (names.markdown) {
			const words = repositoryWords('markdown', names.markdown, areNamesCertain);
			questions.push(question('delete_markdown_repository', `Delete ${words}?`));
		}
	}
	if (names.website) {
		const words = repositoryWords('website', names.website, areNamesCertain);
		questions.push(question('delete_website_repository', `Delete ${words}?`));
	}
	return questions;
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
	const notChosen: (string | null)[] = [];
	if (!answers.delete_data_repository) notChosen.push(names.data);
	const asksForMarkdown = !holdsDataAndMarkdown(names);
	if (asksForMarkdown && !answers.delete_markdown_repository) notChosen.push(names.markdown);
	if (!answers.delete_website_repository) notChosen.push(names.website);

	const reportedNames = new Set(reported.map((name) => name.toLowerCase()));
	return notChosen.filter((name): name is string => name !== null && !reportedNames.has(name.toLowerCase()));
}
