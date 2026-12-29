import { expect, it } from 'vitest';
import { workKindHasGeneration } from './work-generation.shared';

it.each(['project', 'repo', 'app'])('has nothing to generate for a %s', (kind) => {
    expect(workKindHasGeneration(kind)).toBe(false);
});

it.each(['blog', 'landing-page', undefined])('generates the content of a %s', (kind) => {
    expect(workKindHasGeneration(kind)).toBe(true);
});
