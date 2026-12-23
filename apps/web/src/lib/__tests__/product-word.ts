/**
 * Labels made of the product's own names alone. A Work is what people create here, and the word
 * stays English in every language.
 */
const ONLY_THE_PRODUCT_WORD = /^(?:App |Repository )?Works?$/;

export function isOnlyTheProductWord(text: string): boolean {
    return ONLY_THE_PRODUCT_WORD.test(text);
}
