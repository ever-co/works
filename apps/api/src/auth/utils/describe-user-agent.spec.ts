import { describeUserAgent } from './describe-user-agent';

describe('describeUserAgent', () => {
    it.each([
        [
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
            'Microsoft Edge',
            'Windows',
        ],
        [
            'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
            'Chrome',
            'Android',
        ],
        [
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1',
            'Chrome',
            'iPhone',
        ],
        [
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
            'Safari',
            'macOS',
        ],
        [
            'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
            'Firefox',
            'Linux',
        ],
        ['ever-works-cli', 'Ever Works CLI', null],
        ['node', null, null],
        ['', null, null],
        [null, null, null],
    ])('reads %s', (userAgent, browser, system) => {
        expect(describeUserAgent(userAgent)).toEqual({ browser, system });
    });
});
