import { Test, TestingModule } from '@nestjs/testing';
import {
    SettingsSchemaValidatorService,
    SettingsScope,
} from '../services/settings-schema-validator.service';
import { labeledChoices, type JsonSchema } from '@ever-works/plugin';

describe('SettingsSchemaValidatorService', () => {
    let service: SettingsSchemaValidatorService;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [SettingsSchemaValidatorService],
        }).compile();

        service = module.get<SettingsSchemaValidatorService>(SettingsSchemaValidatorService);
    });

    afterEach(() => {
        service.clearCache();
    });

    describe('validateSettings', () => {
        it('should return valid for empty settings when no schema', () => {
            const result = service.validateSettings({}, undefined, 'user');
            expect(result.valid).toBe(true);
            expect(result.errors).toHaveLength(0);
        });

        it('should validate string type correctly', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    apiKey: { type: 'string' },
                },
            };

            const validResult = service.validateSettings({ apiKey: 'test-key' }, schema, 'global');
            expect(validResult.valid).toBe(true);

            const invalidResult = service.validateSettings({ apiKey: 123 }, schema, 'global');
            expect(invalidResult.valid).toBe(false);
            expect(invalidResult.errors.length).toBeGreaterThan(0);
        });

        it('should validate number type correctly', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    maxItems: { type: 'number' },
                },
            };

            const validResult = service.validateSettings({ maxItems: 10 }, schema, 'global');
            expect(validResult.valid).toBe(true);

            const invalidResult = service.validateSettings({ maxItems: 'ten' }, schema, 'global');
            expect(invalidResult.valid).toBe(false);
        });

        it('should validate boolean type correctly', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    enabled: { type: 'boolean' },
                },
            };

            const validResult = service.validateSettings({ enabled: true }, schema, 'global');
            expect(validResult.valid).toBe(true);

            const invalidResult = service.validateSettings({ enabled: 'true' }, schema, 'global');
            expect(invalidResult.valid).toBe(false);
        });

        it('should validate enum values', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    theme: { type: 'string', enum: ['light', 'dark', 'auto'] },
                },
            };

            const validResult = service.validateSettings({ theme: 'dark' }, schema, 'global');
            expect(validResult.valid).toBe(true);

            const invalidResult = service.validateSettings({ theme: 'blue' }, schema, 'global');
            expect(invalidResult.valid).toBe(false);
        });

        it('accepts every labeled choice and refuses any other value', () => {
            const choices = labeledChoices([
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
            ]);
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    theme: { type: 'string', ...choices },
                },
            };

            expect(service.validateSettings({ theme: 'light' }, schema, 'global').valid).toBe(true);
            expect(service.validateSettings({ theme: 'dark' }, schema, 'global').valid).toBe(true);
            expect(service.validateSettings({ theme: 'Dark' }, schema, 'global').valid).toBe(false);
        });

        it('should filter properties by scope', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    globalSetting: { type: 'string', 'x-scope': 'global' },
                    userSetting: { type: 'string', 'x-scope': 'user' },
                    workSetting: { type: 'string', 'x-scope': 'work' },
                },
            };

            // At global scope, only global settings should be validated
            const globalResult = service.validateSettings(
                {
                    globalSetting: 'value',
                    userSetting: 123, // Wrong type but should be ignored at global scope
                },
                schema,
                'global',
            );
            expect(globalResult.valid).toBe(true);

            // At user scope, global and user settings should be validated
            const userResult = service.validateSettings(
                {
                    globalSetting: 'value',
                    userSetting: 123, // Wrong type
                },
                schema,
                'user',
            );
            expect(userResult.valid).toBe(false);

            // At work scope, only global and work settings should be validated
            const workResult = service.validateSettings(
                {
                    globalSetting: 'value',
                    userSetting: 123, // Wrong type but should be ignored at work scope
                    workSetting: 123, // Wrong type - should be caught
                },
                schema,
                'work',
            );
            expect(workResult.valid).toBe(false);

            // At work scope, user-scoped wrong types are ignored
            const workValidResult = service.validateSettings(
                {
                    globalSetting: 'value',
                    userSetting: 123, // Wrong type but ignored at work scope
                    workSetting: 'value',
                },
                schema,
                'work',
            );
            expect(workValidResult.valid).toBe(true);
        });
    });

    describe('validateRequiredFields', () => {
        it('should return valid when all required fields are present', () => {
            const schema: JsonSchema = {
                type: 'object',
                required: ['apiKey'],
                properties: {
                    apiKey: { type: 'string' },
                },
            };

            const result = service.validateRequiredFields({ apiKey: 'test' }, schema, 'global');
            expect(result.valid).toBe(true);
        });

        it('should return invalid when required field is missing', () => {
            const schema: JsonSchema = {
                type: 'object',
                required: ['apiKey'],
                properties: {
                    apiKey: { type: 'string' },
                },
            };

            const result = service.validateRequiredFields({}, schema, 'global');
            expect(result.valid).toBe(false);
            expect(result.errors).toContain('Missing required fields: apiKey');
        });

        it('should return invalid when required field is empty string', () => {
            const schema: JsonSchema = {
                type: 'object',
                required: ['apiKey'],
                properties: {
                    apiKey: { type: 'string' },
                },
            };

            const result = service.validateRequiredFields({ apiKey: '' }, schema, 'global');
            expect(result.valid).toBe(false);
        });

        it('should not require user-scoped fields when validating at work scope', () => {
            const schema: JsonSchema = {
                type: 'object',
                required: ['apiKey', 'defaultModel'],
                properties: {
                    apiKey: { type: 'string', 'x-scope': 'user' },
                    defaultModel: { type: 'string', 'x-scope': 'global' },
                },
            };

            // At work scope, only global+work fields required — apiKey is user-scoped
            const result = service.validateRequiredFields(
                { defaultModel: 'gemini-2.5-flash' },
                schema,
                'work',
            );
            expect(result.valid).toBe(true);
        });

        // Regression: enabling a plugin with only its BYOK secret must not fail
        // on env-backed / defaulted required fields (the plugin-enable 500 that
        // surfaced after secret writes were routed through the validating path).
        // The leniency is OPT-IN via honorRuntimeFallbacks — the strict default
        // is the settings-PATCH contract e2e asserts (a PATCH missing
        // defaultModel is rejected even though the schema has a default).
        it('honorRuntimeFallbacks treats a required field with a schema default as satisfied (e.g. defaultModel)', () => {
            const schema = {
                type: 'object',
                required: ['apiKey', 'defaultModel'],
                properties: {
                    apiKey: { type: 'string', 'x-scope': 'user' },
                    defaultModel: {
                        type: 'string',
                        'x-scope': 'global',
                        default: 'openai/gpt-5-mini',
                    },
                },
            } as unknown as JsonSchema;
            // Strict default (PATCH contract): defaultModel is still required.
            expect(service.validateRequiredFields({ apiKey: 'sk-x' }, schema, 'user').valid).toBe(
                false,
            );
            // Enable path: defaultModel is satisfied by its schema default.
            const lenient = service.validateRequiredFields({ apiKey: 'sk-x' }, schema, 'user', {
                honorRuntimeFallbacks: true,
            });
            expect(lenient.valid).toBe(true);
        });

        it('full validate() with honorRuntimeFallbacks accepts a partial write whose missing required field has a default', () => {
            // This is the ACTUAL path validateAndSeparateSettings takes on plugin
            // enable: validate() = validateRequiredFields THEN the ajv pass. The
            // ajv pass must not re-reject the defaulted field that the required
            // check already treated as satisfied.
            const schema = {
                type: 'object',
                required: ['apiKey', 'defaultModel'],
                properties: {
                    apiKey: { type: 'string', 'x-scope': 'user' },
                    defaultModel: {
                        type: 'string',
                        'x-scope': 'global',
                        default: 'openai/gpt-5-mini',
                    },
                },
            } as unknown as JsonSchema;
            expect(
                service.validate({ apiKey: 'sk-x' }, schema, 'user', {
                    honorRuntimeFallbacks: true,
                }).valid,
            ).toBe(true);
            // Strict default still rejects — the ajv stage keeps the field
            // required when no options are passed.
            expect(service.validate({ apiKey: 'sk-x' }, schema, 'user').valid).toBe(false);
        });

        it('honorRuntimeFallbacks treats an env-backed required field as satisfied only when its env var is set', () => {
            const schema = {
                type: 'object',
                required: ['apiKey'],
                properties: {
                    apiKey: {
                        type: 'string',
                        'x-scope': 'user',
                        'x-secret': true,
                        'x-envVar': 'TEST_VALIDATOR_API_KEY',
                    },
                },
            } as unknown as JsonSchema;
            const lenient = { honorRuntimeFallbacks: true };
            const prev = process.env.TEST_VALIDATOR_API_KEY;
            try {
                delete process.env.TEST_VALIDATOR_API_KEY;
                // Neither supplied nor env-set → genuinely missing.
                expect(service.validateRequiredFields({}, schema, 'user', lenient).valid).toBe(
                    false,
                );
                // Operator provides it via the env var → satisfied without a
                // request value on the enable path...
                process.env.TEST_VALIDATOR_API_KEY = 'operator-key';
                expect(service.validateRequiredFields({}, schema, 'user', lenient).valid).toBe(
                    true,
                );
                // ...but the strict PATCH contract still demands it (x-envVar
                // settings-vs-availability divergence asserted by e2e).
                expect(service.validateRequiredFields({}, schema, 'user').valid).toBe(false);
            } finally {
                if (prev === undefined) delete process.env.TEST_VALIDATOR_API_KEY;
                else process.env.TEST_VALIDATOR_API_KEY = prev;
            }
        });

        it('should require user-scoped fields when validating at user scope', () => {
            const schema: JsonSchema = {
                type: 'object',
                required: ['apiKey'],
                properties: {
                    apiKey: { type: 'string', 'x-scope': 'user' },
                },
            };

            const result = service.validateRequiredFields({}, schema, 'user');
            expect(result.valid).toBe(false);
        });

        it('should only check required fields for the given scope', () => {
            const schema: JsonSchema = {
                type: 'object',
                required: ['globalField', 'workField'],
                properties: {
                    globalField: { type: 'string', 'x-scope': 'global' },
                    workField: { type: 'string', 'x-scope': 'work' },
                },
            };

            // At global scope, only globalField should be required
            const result = service.validateRequiredFields(
                { globalField: 'value' },
                schema,
                'global',
            );
            expect(result.valid).toBe(true);

            // At work scope, both should be required
            const workResult = service.validateRequiredFields(
                { globalField: 'value' },
                schema,
                'work',
            );
            expect(workResult.valid).toBe(false);
        });
    });

    describe('validateRequiredFields with x-requiredGroups', () => {
        it('should pass when at least one field in the group is set', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    oauthToken: { type: 'string' },
                    apiKey: { type: 'string' },
                },
                'x-requiredGroups': [
                    { fields: ['oauthToken', 'apiKey'], message: 'Need one credential' },
                ],
            };

            const result = service.validateRequiredFields(
                { oauthToken: '', apiKey: 'sk-123' },
                schema,
                'global',
            );
            expect(result.valid).toBe(true);
        });

        it('should fail when no field in the group is set', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    oauthToken: { type: 'string' },
                    apiKey: { type: 'string' },
                },
                'x-requiredGroups': [
                    { fields: ['oauthToken', 'apiKey'], message: 'Need one credential' },
                ],
            };

            const result = service.validateRequiredFields(
                { oauthToken: '', apiKey: '' },
                schema,
                'global',
            );
            expect(result.valid).toBe(false);
            expect(result.errors).toContain('Need one credential');
        });

        it('should use default message when no custom message provided', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    fieldA: { type: 'string' },
                    fieldB: { type: 'string' },
                },
                'x-requiredGroups': [{ fields: ['fieldA', 'fieldB'] }],
            };

            const result = service.validateRequiredFields({}, schema, 'global');
            expect(result.valid).toBe(false);
            expect(result.errors[0]).toBe('At least one of [fieldA, fieldB] is required');
        });

        it('should validate multiple groups independently', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    oauthToken: { type: 'string' },
                    apiKey: { type: 'string' },
                    webhookUrl: { type: 'string' },
                    pollingEnabled: { type: 'string' },
                },
                'x-requiredGroups': [
                    { fields: ['oauthToken', 'apiKey'], message: 'Need auth' },
                    { fields: ['webhookUrl', 'pollingEnabled'], message: 'Need delivery method' },
                ],
            };

            const result = service.validateRequiredFields({ apiKey: 'sk-123' }, schema, 'global');
            expect(result.valid).toBe(false);
            expect(result.errors).toContain('Need delivery method');
            expect(result.errors).not.toContain('Need auth');
        });

        it('should include user-scoped group fields at work scope (inherited values)', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    oauthToken: { type: 'string', 'x-scope': 'user' },
                    apiKey: { type: 'string', 'x-scope': 'user' },
                },
                'x-requiredGroups': [
                    { fields: ['oauthToken', 'apiKey'], message: 'Need credential' },
                ],
            };

            // At work scope with empty settings, user-scoped fields are now
            // included (merged settings would carry inherited user values).
            // Empty settings → group fails.
            const result = service.validateRequiredFields({}, schema, 'work');
            expect(result.valid).toBe(false);
            expect(result.errors).toContain('Need credential');
        });

        it('should pass group at work scope when user-scoped field has inherited value', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    oauthToken: { type: 'string', 'x-scope': 'user' },
                    apiKey: { type: 'string' },
                },
                'x-requiredGroups': [
                    { fields: ['oauthToken', 'apiKey'], message: 'Need credential' },
                ],
            };

            // At work scope, merged settings include inherited user oauthToken
            const result = service.validateRequiredFields(
                { oauthToken: 'inherited-token' },
                schema,
                'work',
            );
            expect(result.valid).toBe(true);
        });

        it('should fail group at work scope when user-scoped and global fields are both empty', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    oauthToken: { type: 'string', 'x-scope': 'user' },
                    apiKey: { type: 'string' },
                },
                'x-requiredGroups': [
                    { fields: ['oauthToken', 'apiKey'], message: 'Need credential' },
                ],
            };

            const result = service.validateRequiredFields({}, schema, 'work');
            expect(result.valid).toBe(false);
            expect(result.errors).toContain('Need credential');
        });

        it('should enforce group at matching scope', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    oauthToken: { type: 'string', 'x-scope': 'user' },
                    apiKey: { type: 'string', 'x-scope': 'user' },
                },
                'x-requiredGroups': [
                    { fields: ['oauthToken', 'apiKey'], message: 'Need credential' },
                ],
            };

            const result = service.validateRequiredFields({}, schema, 'user');
            expect(result.valid).toBe(false);
            expect(result.errors).toContain('Need credential');
        });
    });

    describe('validate', () => {
        it('should validate both required fields and schema', () => {
            const schema: JsonSchema = {
                type: 'object',
                required: ['apiKey'],
                properties: {
                    apiKey: { type: 'string' },
                    maxItems: { type: 'number' },
                },
            };

            // Valid settings
            const validResult = service.validate(
                { apiKey: 'test', maxItems: 10 },
                schema,
                'global',
            );
            expect(validResult.valid).toBe(true);

            // Missing required field
            const missingResult = service.validate({ maxItems: 10 }, schema, 'global');
            expect(missingResult.valid).toBe(false);

            // Wrong type
            const wrongTypeResult = service.validate(
                { apiKey: 'test', maxItems: 'ten' },
                schema,
                'global',
            );
            expect(wrongTypeResult.valid).toBe(false);
        });
    });

    describe('format validation', () => {
        it('should validate email format', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    email: { type: 'string', format: 'email' },
                },
            };

            const validResult = service.validateSettings(
                { email: 'test@example.com' },
                schema,
                'global',
            );
            expect(validResult.valid).toBe(true);

            const invalidResult = service.validateSettings(
                { email: 'not-an-email' },
                schema,
                'global',
            );
            expect(invalidResult.valid).toBe(false);
        });

        it('should validate uri format', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    website: { type: 'string', format: 'uri' },
                },
            };

            const validResult = service.validateSettings(
                { website: 'https://example.com' },
                schema,
                'global',
            );
            expect(validResult.valid).toBe(true);

            const invalidResult = service.validateSettings(
                { website: 'not-a-url' },
                schema,
                'global',
            );
            expect(invalidResult.valid).toBe(false);
        });
    });

    describe('minLength/maxLength validation', () => {
        it('should validate string length constraints', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    password: { type: 'string', minLength: 8, maxLength: 20 },
                },
            };

            const validResult = service.validateSettings(
                { password: 'validpass123' },
                schema,
                'global',
            );
            expect(validResult.valid).toBe(true);

            const tooShortResult = service.validateSettings(
                { password: 'short' },
                schema,
                'global',
            );
            expect(tooShortResult.valid).toBe(false);

            const tooLongResult = service.validateSettings(
                { password: 'this-password-is-way-too-long' },
                schema,
                'global',
            );
            expect(tooLongResult.valid).toBe(false);
        });
    });

    describe('minimum/maximum validation', () => {
        it('should validate number range constraints', () => {
            const schema: JsonSchema = {
                type: 'object',
                properties: {
                    age: { type: 'number', minimum: 0, maximum: 120 },
                },
            };

            const validResult = service.validateSettings({ age: 25 }, schema, 'global');
            expect(validResult.valid).toBe(true);

            const tooLowResult = service.validateSettings({ age: -5 }, schema, 'global');
            expect(tooLowResult.valid).toBe(false);

            const tooHighResult = service.validateSettings({ age: 150 }, schema, 'global');
            expect(tooHighResult.valid).toBe(false);
        });
    });

    // CodeQL js/resource-exhaustion-from-deep-object-traversal: settings are a
    // request body, and Ajv runs with `allErrors: true`, so it walks the whole
    // value and reports one error per offending element.
    describe('a wrong choice of a setting with labelled choices', () => {
        const databaseChoices = labeledChoices([
            { value: 'managed', label: 'Managed database' },
            { value: 'custom', label: 'My own database' },
        ]);
        const oneOfError = '/choice: must match exactly one schema in oneOf';

        function errorsFor(settings: Record<string, unknown>, property: JsonSchema): string[] {
            const schema: JsonSchema = { type: 'object', properties: { choice: property } };
            return service.validateSettings(settings, schema, 'global').errors;
        }

        it('answers one error, with the allowed values', () => {
            const property: JsonSchema = { type: 'string', ...databaseChoices };

            const errors = errorsFor({ choice: 'shared' }, property);

            expect(errors).toEqual([
                '/choice: must be equal to one of the allowed values. Allowed values: managed, custom',
            ]);
        });

        it('keeps the other errors of the same setting', () => {
            const property: JsonSchema = { type: 'string', ...databaseChoices };

            const errors = errorsFor({ choice: 7 }, property);

            expect(errors).toHaveLength(2);
            expect(errors).toContain('/choice: must be string (expected string)');
        });

        it('answers one error for each wrong item of a list', () => {
            const items: JsonSchema = { type: 'string', ...databaseChoices };

            const errors = errorsFor(
                { choice: ['managed', 'shared', 'none'] },
                { type: 'array', items },
            );

            expect(errors).toEqual([
                expect.stringMatching(/^\/choice\/1: .*Allowed values: managed, custom$/),
                expect.stringMatching(/^\/choice\/2: .*Allowed values: managed, custom$/),
            ]);
        });

        it('counts a wrong setting once among the errors it does not list', () => {
            const property: JsonSchema = { type: 'string', ...databaseChoices };
            const names = Array.from({ length: 25 }, (_, index) => `choice${index}`);
            const properties = Object.fromEntries(names.map((name) => [name, property]));
            const settings = Object.fromEntries(names.map((name) => [name, 'shared']));

            const { errors } = service.validateSettings(
                settings,
                { type: 'object', properties },
                'global',
            );

            expect(errors).toHaveLength(21);
            expect(errors.at(-1)).toBe('…and 5 more errors');
        });

        it('answers the same, and as fast, when the setting has a long name', () => {
            const choices = labeledChoices(
                Array.from({ length: 10 }, (_, index) => ({
                    value: `size-${index}`,
                    label: `Size ${index}`,
                })),
            );
            const sizesByName: JsonSchema = {
                type: 'object',
                additionalProperties: { type: 'array', items: { type: 'string', ...choices } },
            };
            const wrongSizes = Array.from({ length: 1000 }, (_, index) => `wrong-${index}`);
            const longName = 'n'.repeat(20_000);

            const forShortName = errorsFor({ choice: { shirts: wrongSizes } }, sizesByName);
            const startedAt = performance.now();
            const forLongName = errorsFor({ choice: { [longName]: wrongSizes } }, sizesByName);
            const elapsedMs = performance.now() - startedAt;

            expect(forShortName).toHaveLength(21);
            expect(forShortName.at(-1)).toBe('…and 980 more errors');
            const renamed = forLongName.map((error) => error.replace(longName, 'shirts'));
            expect(renamed).toEqual(forShortName);
            expect(elapsedMs).toBeLessThan(2000);
        });

        it('keeps the oneOf error of a value that the enum allows but no label names', () => {
            const errors = errorsFor(
                { choice: ['none', 'shared'] },
                {
                    type: 'array',
                    items: { ...databaseChoices, enum: ['managed', 'custom', 'shared'] },
                },
            );

            expect(errors).toEqual([
                expect.stringMatching(/^\/choice\/0: .*Allowed values: managed, custom, shared$/),
                '/choice/1: must be equal to constant',
                '/choice/1: must be equal to constant',
                '/choice/1: must match exactly one schema in oneOf',
            ]);
        });

        it('keeps every error of a oneOf whose branches are rules of their own', () => {
            const errors = errorsFor(
                { choice: { kind: 'unknown' } },
                {
                    type: 'object',
                    oneOf: [
                        { properties: { kind: { const: 'github' } }, required: ['kind'] },
                        { properties: { kind: { const: 'dockerhub' } }, required: ['kind'] },
                    ],
                },
            );

            expect(errors).toEqual([
                '/choice/kind: must be equal to constant',
                '/choice/kind: must be equal to constant',
                oneOfError,
            ]);
        });

        it('keeps the oneOf errors beside an enum when a branch is more than a choice', () => {
            const errors = errorsFor(
                { choice: 'c' },
                {
                    type: 'string',
                    enum: ['a', 'b'],
                    oneOf: [{ const: 'a' }, { const: 'b', minLength: 2 }],
                },
            );

            expect(errors).toContain(oneOfError);
            expect(errors).toContain('/choice: must be equal to constant');
        });

        it('keeps the oneOf errors of labelled choices without an enum', () => {
            const errors = errorsFor(
                { choice: 'shared' },
                { type: 'string', oneOf: databaseChoices.oneOf },
            );

            expect(errors).toContain(oneOfError);
        });
    });

    describe('a value that is stored already', () => {
        const schema = {
            type: 'object',
            properties: {
                count: { type: 'number', maximum: 10 },
                hosts: { type: 'array', items: { type: 'string', maxLength: 5 } },
                'a/b~c': { type: 'number', maximum: 10 },
                token: { type: 'string', maxLength: 5, 'x-secret': true },
            },
            additionalProperties: false,
        } as unknown as JsonSchema;

        const isAccepted = (settings: Record<string, unknown>, stored = settings) =>
            service.validateSettings(settings, schema, 'user', {
                storedSettings: structuredClone(stored),
            }).valid;

        it.each([
            ['a number', { count: 50 }],
            ['a list', { hosts: ['far.too.long'] }],
            ['a setting with a slash in its name', { 'a/b~c': 50 }],
        ])('passes unchanged: %s', (_case, settings) => {
            expect(service.validateSettings(settings, schema, 'user').valid).toBe(false);
            expect(isAccepted(settings)).toBe(true);
        });

        it.each([
            ['another number', { count: 51 }, { count: 50 }],
            ['a number stored as text', { count: 50 }, { count: '50' }],
            ['a longer list', { hosts: ['far.too.long', 'a'] }, { hosts: ['far.too.long'] }],
            ['a value nobody stored', { count: 50 }, {}],
            ['the value of another setting', { count: 50 }, { 'a/b~c': 50 }],
            ['a secret', { token: 'too long' }, { token: 'too long' }],
            ['an unknown setting', { other: 1 }, { other: 1 }],
        ])('is refused as before: %s', (_case, settings, stored) => {
            expect(isAccepted(settings, stored)).toBe(false);
        });

        it('reports only the errors of the changed values', () => {
            const settings = { count: 50, hosts: ['far.too.long'] };
            const { errors } = service.validateSettings(settings, schema, 'user', {
                storedSettings: { count: 50 },
            });
            expect(errors).toHaveLength(1);
            expect(errors[0]).toContain('hosts');
        });
    });

    describe('bounded work on a hostile settings body', () => {
        const schema: JsonSchema = {
            type: 'object',
            properties: {
                config: { type: 'object' },
                tags: { type: 'array', items: { type: 'string' } },
            },
        };

        const nested = (depth: number): Record<string, unknown> => {
            let value: Record<string, unknown> = {};
            for (let level = 0; level < depth; level += 1) value = { a: value };
            return value;
        };

        it('refuses a value nested deeper than any settings object, without validating it', () => {
            const result = service.validateSettings({ config: nested(1_000) }, schema, 'global');

            expect(result.valid).toBe(false);
            expect(result.errors).toEqual([expect.stringMatching(/too deeply nested/)]);
        });

        it('refuses a body with more values than any settings object, without validating it', () => {
            // "Without validating it" is asserted on the MECHANISM — Ajv's validator is never even
            // fetched — not on the clock. A "< 200 ms" bound here measured the machine as much as
            // the code, and a shared, CPU-throttled CI runner can stall that long on its own
            // (develop CI, 2026-10-09).
            const getValidator = jest.spyOn(
                service as unknown as { getValidator: (...args: unknown[]) => unknown },
                'getValidator',
            );
            const tags = new Array(200_000).fill(0);

            const result = service.validateSettings({ tags }, schema, 'global');

            expect(result.valid).toBe(false);
            expect(result.errors).toEqual([expect.stringMatching(/too large/)]);
            expect(getValidator).not.toHaveBeenCalled();
            getValidator.mockRestore();
        });

        it('reports a bounded number of errors for a body within the limits', () => {
            const result = service.validateSettings(
                { tags: new Array(5_000).fill(0) },
                schema,
                'global',
            );

            expect(result.valid).toBe(false);
            expect(result.errors.length).toBeLessThanOrEqual(21);
            expect(result.errors[0]).toBe('/tags/0: must be string (expected string)');
            expect(result.errors[result.errors.length - 1]).toMatch(/4980 more errors/);
        });

        it('still validates an ordinary nested settings value', () => {
            const result = service.validateSettings(
                { config: nested(10), tags: ['a', 'b'] },
                schema,
                'global',
            );

            expect(result).toEqual({ valid: true, errors: [] });
        });
    });
});
