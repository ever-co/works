import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FormFieldDefinition } from '@/lib/api/types-only';
import { DynamicPluginFields } from './DynamicPluginFields';

vi.mock('next-intl', () => ({
    useLocale: () => 'de',
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

/** Some plugins load large packages the first time. */
const LOADING_TIME = 120_000;

const PLUGINS_FOLDER = resolve(__dirname, '../../../../../../../packages/plugins');

interface FormPlugin {
    getFormFields: () => FormFieldDefinition[];
}

/** Every plugin with fields in the generation form, so a new pipeline is checked as well. */
function pluginsWithFormFields(): string[] {
    return readdirSync(PLUGINS_FOLDER).filter((folder) => {
        const manifest = resolve(PLUGINS_FOLDER, folder, 'package.json');
        if (!existsSync(manifest)) return false;
        const { everworks } = JSON.parse(readFileSync(manifest, 'utf8'));
        return everworks.plugin.capabilities.includes('form-schema-provider');
    });
}

async function loadPlugin(folder: string): Promise<FormPlugin> {
    const entry = pathToFileURL(resolve(PLUGINS_FOLDER, folder, 'src/index.ts')).href;
    const { default: exported } = await import(/* @vite-ignore */ entry);
    if (typeof exported === 'function') return new exported();
    return exported;
}

function refusedFields(fields: FormFieldDefinition[]): string[] {
    const presets = Object.fromEntries(fields.map((field) => [field.name, field.defaultValue]));
    const { container } = render(
        <DynamicPluginFields fields={fields} values={presets} onChange={vi.fn()} />,
    );
    const inputs = [...container.querySelectorAll('input')];
    const refused = inputs.filter((input) => !input.validity.valid);
    return refused.map((input) => input.labels?.[0]?.textContent ?? input.id);
}

describe('the presets of the generation form', () => {
    it('finds the pipelines', () => {
        expect(pluginsWithFormFields()).toEqual(
            expect.arrayContaining(['agent-pipeline', 'standard-pipeline', 'zapier']),
        );
    });

    // The browser keeps back the whole form over one such field, so "Generate" does nothing.
    it.each(pluginsWithFormFields())(
        'of %s are accepted by their own fields',
        async (folder) => {
            const plugin = await loadPlugin(folder);

            expect(refusedFields(plugin.getFormFields())).toEqual([]);
        },
        LOADING_TIME,
    );
});
