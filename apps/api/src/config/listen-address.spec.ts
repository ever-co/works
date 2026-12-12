import { DEFAULT_API_PORT, resolveListenAddress } from './listen-address';

describe('resolveListenAddress', () => {
    it('listens on every interface on the default port when nothing is set', () => {
        expect(resolveListenAddress({})).toEqual({ port: DEFAULT_API_PORT });
    });

    it('takes the port from PORT', () => {
        expect(resolveListenAddress({ PORT: '3101' })).toEqual({ port: '3101' });
    });

    it('binds the address in API_HOST (the desktop app passes the loopback address)', () => {
        expect(resolveListenAddress({ PORT: '3101', API_HOST: ' 127.0.0.1 ' })).toEqual({
            port: '3101',
            host: '127.0.0.1',
        });
    });

    it('ignores a blank API_HOST and the unrelated HOST and HOSTNAME', () => {
        expect(
            resolveListenAddress({ API_HOST: '  ', HOST: 'my-laptop', HOSTNAME: 'pod-1' }),
        ).toEqual({
            port: DEFAULT_API_PORT,
        });
    });
});
