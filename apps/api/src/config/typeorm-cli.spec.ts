import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const API_ROOT = join(__dirname, '..', '..');

interface TypeormCliCompilerOptions {
    resolveJsonModule?: boolean;
    paths: Record<string, string[]>;
}

function typeormCliCompilerOptions(): TypeormCliCompilerOptions {
    const tsconfig = JSON.parse(readFileSync(join(API_ROOT, 'tsconfig.typeorm.json'), 'utf8'));
    return tsconfig.compilerOptions;
}

describe('the TypeORM command line (pnpm typeorm, migration:run, migration:generate)', () => {
    it('loads the contracts package from files Node can run, not from its type declarations', () => {
        const { paths } = typeormCliCompilerOptions();
        const targets = [...paths['@ever-works/contracts'], ...paths['@ever-works/contracts/*']];

        for (const target of targets) {
            expect(target).toMatch(/\.cjs$/);
        }
    });

    it('accepts the JSON files the agent package imports', () => {
        expect(typeormCliCompilerOptions().resolveJsonModule).toBe(true);
    });
});
