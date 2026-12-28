import { redactSecrets } from '../utils/secret-scan';

/**
 * Skills shelf: takes personal data out of a run's text.
 *
 * A Skill is read by every later run it is attached to, while the run it is
 * written from held one customer's mail, one order, one account. The text is
 * scrubbed twice: before a model reads it, and again on what the model wrote.
 * A name is not recognisable by its shape, so the model is told to leave names
 * out and a person reads the draft before it is used.
 */

const EMAIL_MARK = '[email]';
const NUMBER_MARK = '[number]';
const ID_MARK = '[id]';
const ADDRESS_MARK = '[address]';

const EMAIL_RE = /[^\s@<>"'(),;:[\]]{1,64}@[^\s@<>"'(),;:[\]]{1,190}\.[^\s@<>"'(),;:[\].]{2,24}/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/gi;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IBAN_RE = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;
const LONG_WORD_RE = /[A-Za-z0-9_-]{24,}/g;
const NUMBER_RUN_RE = /\+?\(?\d[\d ().\/-]{6,24}\d/g;
const ISO_DATE_RE = /\b(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g;

/** A phone, card, account or order number has at least this many digits. */
const PERSONAL_NUMBER_MIN_DIGITS = 8;
/** Longest part of a readable identifier (`send_weekly_report_2026`). */
const READABLE_PART_MAX_CHARS = 16;

export function scrubRunText(text: string): string {
    if (!text) return '';
    return redactSecrets(text)
        .cleaned.replace(URL_RE, scrubUrl)
        .replace(EMAIL_RE, EMAIL_MARK)
        .replace(UUID_RE, ID_MARK)
        .replace(IBAN_RE, NUMBER_MARK)
        .replace(IPV4_RE, ADDRESS_MARK)
        .replace(LONG_WORD_RE, scrubLongWord)
        .replace(NUMBER_RUN_RE, scrubNumberRun);
}

/** Keeps where a page is, drops who asked for it: the user part, the query and the fragment. */
function scrubUrl(url: string): string {
    const [address] = url.split(/[?#]/, 1);
    return address.replace(/^(https?:\/\/)[^/@]*@/i, '$1');
}

/** A long word that mixes letters and digits is a key or an id, unless it reads as words. */
function scrubLongWord(word: string): string {
    const hasDigit = /\d/.test(word);
    const hasLetter = /[A-Za-z]/.test(word);
    if (!hasDigit || !hasLetter) return word;
    const parts = word.split(/[-_]+/);
    const readsAsWords = parts.every((part) => part.length <= READABLE_PART_MAX_CHARS);
    if (readsAsWords && parts.length > 1) return word;
    return ID_MARK;
}

function scrubNumberRun(run: string): string {
    // A date may stay, but not the number that happens to stand next to it.
    const besidesDates = run.replace(ISO_DATE_RE, '');
    const digits = besidesDates.replace(/\D/g, '').length;
    if (digits < PERSONAL_NUMBER_MIN_DIGITS) return run;
    return NUMBER_MARK;
}
