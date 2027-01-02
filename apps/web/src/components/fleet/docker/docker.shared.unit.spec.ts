import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import arabic from '../../../../messages/ar.json';
import english from '../../../../messages/en.json';
import { isolateLeftToRight } from '@/lib/utils/bidi';
import { portsText } from './docker.shared';

const web = { hostIp: null, hostPort: 8080, containerPort: 80, proto: 'tcp' as const };
const dns = { hostIp: null, hostPort: 5353, containerPort: 53, proto: 'udp' as const };
const database = { hostIp: null, hostPort: null, containerPort: 5432, proto: 'tcp' as const };

function internalIn(locale: 'ar' | 'en') {
    const messages = locale === 'ar' ? arabic : english;
    const t = createTranslator({ locale, messages, namespace: 'fleet.docker' });
    return (port: number) => t('internalPort', { port });
}

describe('portsText', () => {
    it('keeps the host port of each pair first on a right-to-left page', () => {
        expect(portsText([web, dns], internalIn('ar'))).toBe(
            `${isolateLeftToRight(':8080→80')} ${isolateLeftToRight(':5353→53/udp')}`,
        );
    });

    it('names a port the computer does not publish in the language of the page', () => {
        expect(portsText([database], internalIn('en'))).toContain('(internal 5432)');
        expect(portsText([database], internalIn('ar'))).toContain('(داخلي 5432)');
    });

    it('shows a dash for a container without ports', () => {
        expect(portsText([], internalIn('en'))).toBe('—');
    });
});
