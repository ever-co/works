/**
 * The rule for the short name (slug) of an entry, and for when two names are one. The platform and the plugins share
 * it, because they compare each other's slugs.
 *
 * Not part of the package's main entry: `hash-slug.ts` imports `node:crypto`, which breaks client bundles.
 */
export * from './slug.js';
export * from './hash-slug.js';
export * from './same-name.js';
