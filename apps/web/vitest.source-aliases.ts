import path from 'node:path';

/**
 * Workspace packages the unit specs load from source. The gates (`node-contract-gate` in ci.yml,
 * `node-contract` in promotion-gate.yml) run some of these specs right after the install, before
 * any package is built, so a package entry in `dist` does not exist there.
 */
export const SOURCE_ALIASES: Record<string, string> = {
    '@ever-works/contracts/domain': path.resolve(
        __dirname,
        '../../packages/contracts/src/domain/index.ts',
    ),
};
