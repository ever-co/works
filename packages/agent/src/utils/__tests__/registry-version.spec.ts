import { isRegistryVersion } from '../registry-version';

describe('isRegistryVersion', () => {
    it.each([
        '1.2.3',
        'v1.2.3',
        '=1.2.3',
        ' 1.2.3 ',
        '1.2.3-rc.1',
        '1.2.3+build.7',
        '^1.2',
        '~1.2.3',
        '1.x || 2.x',
        '>=1.0.0 <2',
        '1.0.0 - 2.0.0',
        '*',
        '',
        'latest',
        'next.1',
        'beta_1',
    ])('accepts %j', (text) => {
        expect(isRegistryVersion(text)).toBe(true);
    });

    it.each([
        'file:../demo',
        'file:../demo 1.2.3',
        '../demo',
        '.',
        'C:\\demo',
        'demo.tgz',
        'https://registry.example/demo.tgz',
        'git+https://git.example/demo.git',
        'github:owner/demo',
        'owner/demo',
        'npm:other@1.2.3',
        '^1.2.3 || file:demo',
        '1.2.3@latest',
        'two words',
        '\ud800',
    ])('refuses %j', (text) => {
        expect(isRegistryVersion(text)).toBe(false);
    });
});
