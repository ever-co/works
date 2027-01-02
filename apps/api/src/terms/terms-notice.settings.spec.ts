import { readTermsNoticeSettings, termsApplyFrom } from './terms-notice.settings';

const ANNOUNCED = {
    TERMS_UPDATE_NOTICE_VERSION: '1.2.0',
    TERMS_UPDATE_NOTICE_DATE: '2027-01-01',
    TERMS_UPDATE_NOTICE_URL: 'https://example.com/terms/what-changes',
};

describe('readTermsNoticeSettings', () => {
    it('announces nothing when nothing is set, and that is no problem', () => {
        expect(readTermsNoticeSettings({})).toEqual({ settings: null, problem: null });
        expect(
            readTermsNoticeSettings({
                TERMS_UPDATE_NOTICE_VERSION: '',
                TERMS_UPDATE_NOTICE_DATE: ' ',
                TERMS_UPDATE_NOTICE_URL: '',
            }),
        ).toEqual({ settings: null, problem: null });
    });

    it('reads the three settings', () => {
        expect(readTermsNoticeSettings(ANNOUNCED)).toEqual({
            settings: {
                version: '1.2.0',
                publishedOn: '2027-01-01',
                changesUrl: 'https://example.com/terms/what-changes',
            },
            problem: null,
        });
    });

    it.each([
        ['TERMS_UPDATE_NOTICE_VERSION', undefined],
        ['TERMS_UPDATE_NOTICE_DATE', undefined],
        ['TERMS_UPDATE_NOTICE_DATE', '1 January 2027'],
        ['TERMS_UPDATE_NOTICE_DATE', '2027-02-30'],
        ['TERMS_UPDATE_NOTICE_URL', undefined],
        ['TERMS_UPDATE_NOTICE_URL', '/terms'],
        ['TERMS_UPDATE_NOTICE_URL', 'javascript:alert(1)'],
    ])('announces nothing and names %s when it is %s', (name, value) => {
        const { settings, problem } = readTermsNoticeSettings({ ...ANNOUNCED, [name]: value });

        expect(settings).toBeNull();
        expect(problem).toContain(name);
    });
});

describe('termsApplyFrom', () => {
    it.each([
        ['2027-01-01T00:00:00.000Z', '2027-02-01'],
        ['2027-01-01T20:00:00.000Z', '2027-02-01'],
        ['2027-12-15T23:59:59.999Z', '2028-01-15'],
    ])('gives 30 full days to somebody who first saw the notice at %s', (firstSeenAt, expected) => {
        expect(termsApplyFrom(new Date(firstSeenAt))).toBe(expected);
    });
});
