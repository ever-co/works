import { describe, expect, it } from 'vitest';
import { withBackground } from '../background-prompt';

describe('withBackground', () => {
	it('puts the Knowledge Base before the recalled memory', () => {
		const prompt = withBackground('Do the work.', {
			kbPrompt: '<kb>voice</kb>',
			memoryRecall: '<memory>past</memory>'
		});

		expect(prompt).toBe('Do the work.\n\n<kb>voice</kb>\n\n<memory>past</memory>');
	});

	it('puts the Skills right after the instructions they shape', () => {
		const prompt = withBackground('Do the work.', {
			skillsPrompt: '<skill>style</skill>',
			kbPrompt: '<kb>voice</kb>'
		});

		expect(prompt).toBe('Do the work.\n\n<skill>style</skill>\n\n<kb>voice</kb>');
	});

	it('adds only what is there', () => {
		expect(withBackground('Do the work.', { kbPrompt: '<kb>voice</kb>' })).toBe('Do the work.\n\n<kb>voice</kb>');
		expect(withBackground('Do the work.', {})).toBe('Do the work.');
		expect(withBackground('Do the work.', undefined)).toBe('Do the work.');
	});

	it('leaves braces and dollar signs of a document as they are', () => {
		expect(withBackground('Do the work.', { kbPrompt: '{workName} costs $1 $&' })).toContain(
			'{workName} costs $1 $&'
		);
	});
});
