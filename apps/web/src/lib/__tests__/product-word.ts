/** A Work is what people create here. The word is part of the brand and stays English in every language. */
const PRODUCT_WORD = /(?<![A-Za-z])Works?(?![A-Za-z])/;

/** Labels made of the product's own names alone. They read the same in every language. */
const ONLY_THE_PRODUCT_WORD = /^(?:App |Repository )?Works?$/;

export function namesTheProduct(text: string): boolean {
    return PRODUCT_WORD.test(text);
}

export function isOnlyTheProductWord(text: string): boolean {
    return ONLY_THE_PRODUCT_WORD.test(text);
}
