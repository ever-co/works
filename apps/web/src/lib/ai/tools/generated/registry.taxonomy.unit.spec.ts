import { describe, expect, it } from 'vitest';
import { ALL_OPERATIONS } from './registry.all';

describe('operations on a category, tag or collection', () => {
    it.each([
        'update_category',
        'delete_category',
        'update_tag',
        'delete_tag',
        'update_collection',
        'delete_collection',
    ])('%s can name the entry it means', (toolName) => {
        const operation = ALL_OPERATIONS.find((entry) => entry.toolName === toolName);
        const param = operation?.params?.find((entry) => entry.name === 'currentName');

        expect(param).toMatchObject({ in: 'query', type: 'string' });
        expect(param?.required).toBeUndefined();
    });
});
