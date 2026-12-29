import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import es from '../../../messages/es.json';
import fr from '../../../messages/fr.json';
import he from '../../../messages/he.json';
import hi from '../../../messages/hi.json';
import it_ from '../../../messages/it.json';
import pt from '../../../messages/pt.json';

const CASES = [
    ['es', es, '1 omitido', '2 omitidos'],
    ['fr', fr, '1 ignorée', '2 ignorées'],
    ['he', he, '1 דולג', '2 דולגו'],
    ['hi', hi, '1 छोड़ा गया', '2 छोड़े गए'],
    ['it', it_, '1 saltato', '2 saltati'],
    ['pt', pt, '1 ignorado', '2 ignorados'],
] as const;

describe('the counter of skipped set-up steps', () => {
    it.each(CASES)('counts one and several in %s', (locale, messages, one, several) => {
        const t = createTranslator({ locale, messages, namespace: 'dashboard.getSetUp' });
        const counted = (skipped: number) => t('counterSkipped', { done: 3, total: 6, skipped });

        expect(counted(1).endsWith(`· ${one}`)).toBe(true);
        expect(counted(2).endsWith(`· ${several}`)).toBe(true);
    });
});
