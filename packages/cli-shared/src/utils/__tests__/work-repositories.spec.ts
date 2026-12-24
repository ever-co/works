import { describe, expect, it } from 'vitest';
import type { Work } from '../../prompts/work-prompt.service.js';
import {
	deleteRepositoryQuestions,
	describeKeptRepositories,
	repositoriesNotChosen,
	workRepositoryNames
} from '../work-repositories.js';

const work = (relatedRepositories?: Record<string, { owner?: string; repo?: string }>): Work =>
	({ slug: 'ai-tools', owner: 'anna', sourceRepository: { relatedRepositories } }) as unknown as Work;

const twoRepositories = workRepositoryNames(work());
const oneRepository = workRepositoryNames(
	work({ data: { owner: 'Storage', repo: 'ai-tools-7f3a' }, work: { owner: 'storage', repo: 'AI-tools-7f3a' } })
);

describe('workRepositoryNames', () => {
	it('makes the names from the slug when none is recorded', () => {
		expect(twoRepositories).toEqual({
			data: 'anna/ai-tools-data',
			markdown: 'anna/ai-tools',
			website: 'anna/ai-tools-website'
		});
	});

	it('takes a recorded name first', () => {
		expect(oneRepository.data).toBe('Storage/ai-tools-7f3a');
		expect(oneRepository.website).toBe('anna/ai-tools-website');
	});
});

describe('the names a newer API answers', () => {
	const imported = { data: 'acme/recipes', markdown: 'marie/recipes', website: 'marie/recipes-website' };

	it('come before the recorded and the made ones', () => {
		const recorded = work({ data: { owner: 'acme', repo: 'recipes' } });
		expect(workRepositoryNames({ ...recorded, owner: 'acme', repositoryNames: imported })).toEqual(imported);
	});

	it('are in the questions', () => {
		const messages = deleteRepositoryQuestions(imported, false, true).map((question) => question.message);
		expect(messages).toEqual([
			'Delete data repository acme/recipes?',
			'Delete markdown repository marie/recipes?',
			'Delete website repository marie/recipes-website?'
		]);
	});

	it('leave out what the kind of the Work does not have', () => {
		const code = { data: 'marie/recipes', markdown: null, website: null };

		const asked = deleteRepositoryQuestions(code, false, true).map((question) => question.name);

		expect(asked).toEqual(['delete_data_repository']);
		expect(repositoriesNotChosen(code, {}, [])).toEqual(['marie/recipes']);
	});
});

describe('deleteRepositoryQuestions', () => {
	it('asks one question about a repository that holds both, whatever the case of its name', () => {
		const questions = deleteRepositoryQuestions(oneRepository, false);

		expect(questions.map((question) => question.name)).toEqual([
			'delete_data_repository',
			'delete_website_repository'
		]);
		expect(questions[0].message).toBe(
			'Delete repository Storage/ai-tools-7f3a? It holds both the data and the markdown.'
		);
	});

	it.each([true, false])('keeps the three questions for two repositories, each with the default %s', (byDefault) => {
		expect(deleteRepositoryQuestions(twoRepositories, byDefault)).toEqual([
			{
				type: 'confirm',
				name: 'delete_data_repository',
				message: 'Delete data repository?',
				default: byDefault
			},
			{
				type: 'confirm',
				name: 'delete_markdown_repository',
				message: 'Delete markdown repository?',
				default: byDefault
			},
			{
				type: 'confirm',
				name: 'delete_website_repository',
				message: 'Delete website repository?',
				default: byDefault
			}
		]);
	});
});

describe('describeKeptRepositories', () => {
	it.each([
		['not_proven', 'stays on GitHub'],
		['used_by_another_work', 'another Work uses it'],
		['platform_storage', 'contact support'],
		['not_confirmed', 'may still be there'],
		['recorded_under_another_name', 'under another account or name']
	])('says why for %s', (reason, words) => {
		const [line] = describeKeptRepositories([{ repository: 'anna/ai-tools', reason }]);
		expect(line).toMatch(/^anna\/ai-tools: /);
		expect(line).toContain(words);
	});

	it('names the repository alone for a reason of a newer API', () => {
		expect(describeKeptRepositories([{ repository: 'anna/ai-tools', reason: 'moved' }])).toEqual(['anna/ai-tools']);
	});

	it('has nothing to say for an API that names none', () => {
		expect(describeKeptRepositories(undefined)).toEqual([]);
	});
});

describe('repositoriesNotChosen', () => {
	const nothing = { delete_data_repository: false, delete_website_repository: false };

	it('names one repository once', () => {
		expect(repositoriesNotChosen(oneRepository, nothing, [])).toEqual([
			'Storage/ai-tools-7f3a',
			'anna/ai-tools-website'
		]);
	});

	it('leaves out what the API reported on', () => {
		expect(repositoriesNotChosen(twoRepositories, nothing, ['Anna/ai-tools-data'])).toEqual([
			'anna/ai-tools',
			'anna/ai-tools-website'
		]);
	});
});
