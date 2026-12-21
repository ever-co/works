import { describe, expect, it } from 'vitest';
import { enumOptionLabel } from './utils';

describe('enumOptionLabel', () => {
    it('reads a dashed or underscored value as words', () => {
        expect(enumOptionLabel('public-only')).toBe('Public only');
        expect(enumOptionLabel('clone-and-push')).toBe('Clone and push');
        expect(enumOptionLabel('use_work')).toBe('Use work');
    });

    it('splits a camel-cased value', () => {
        expect(enumOptionLabel('acceptEdits')).toBe('Accept edits');
        expect(enumOptionLabel('dontAsk')).toBe('Dont ask');
    });

    it('capitalises a single word and keeps an acronym', () => {
        expect(enumOptionLabel('daily')).toBe('Daily');
        expect(enumOptionLabel('GET')).toBe('GET');
        expect(enumOptionLabel('k8s-works-shared')).toBe('K8s works shared');
    });

    it('shows a value it cannot split as it is', () => {
        expect(enumOptionLabel('')).toBe('');
        expect(enumOptionLabel('--')).toBe('--');
        expect(enumOptionLabel(42)).toBe('42');
    });
});
