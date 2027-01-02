import ts from 'typescript';

/** One English text written into the source, where it cannot follow the page's language. */
export interface ComponentText {
    line: number;
    text: string;
}

/** Attributes and object properties whose value a person reads or hears. */
const READ_NAMES = new Set([
    'alt',
    'aria-description',
    'aria-label',
    'aria-roledescription',
    'aria-valuetext',
    'ariaLabel',
    'cancelLabel',
    'confirmLabel',
    'description',
    'emptyText',
    'heading',
    'helperText',
    'helpText',
    'hint',
    'label',
    'placeholder',
    'subtitle',
    'title',
    'tooltip',
]);

/** Calls that put their argument on the page: a toast, a browser dialog, the state an error is shown from. */
const SHOWING_CALL =
    /^(?:toast(?:\.\w+)?|(?:window\.)?(?:alert|confirm)|(?:\w+\.)?set\w*(?:Error|Message|Notice|Warning)|readableErrorMessage)$/;

/** A value, a path, a pattern or a key: `EVER_KEY=value`, `0 9 * * MON`, `org/repo`, `bg-card px-2`. */
function isMachineText(text: string): boolean {
    const hasSentenceWord = /(?:^|[\s("“])[A-Z]?[a-z]{2,}(?=$|[\s.,:;!?…)"”’'])/.test(text);
    const isUrl = /^[a-z]+:\/\//.test(text);
    const isIdentifier = /^[a-z0-9_.:/@{}*,-]+$/.test(text);
    return !hasSentenceWord || isUrl || isIdentifier;
}

/** Names of products, the same in every language. */
const NAMES = new Set([
    'npm',
    'Bahasa Indonesia',
    'Claude Code',
    'Ever Email Router',
    'GitHub Packages',
    'Mailchimp Transactional (Mandrill)',
]);

/** Elements whose content is typed or copied as it stands: a command, a key, a file. */
const LITERAL_ELEMENTS = new Set(['code', 'kbd', 'pre', 'samp', 'style']);

function isInsideLiteralElement(node: ts.Node): boolean {
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (!ts.isJsxElement(parent)) continue;
        if (LITERAL_ELEMENTS.has(parent.openingElement.tagName.getText())) return true;
    }
    return false;
}

function plain(text: string): string {
    return text
        .replace(/&[a-z]+;|&#\d+;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** The string literals a value can end up as: both halves of a condition, a fallback, a template. */
function literalsOf(node: ts.Node | undefined): Array<{ node: ts.Node; text: string }> {
    if (!node) return [];
    if (ts.isStringLiteralLike(node)) return [{ node, text: node.text }];
    if (ts.isTemplateExpression(node)) {
        const text = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
        const inside = node.templateSpans.flatMap((span) => literalsOf(span.expression));
        return [{ node, text: text.join(' … ') }, ...inside];
    }
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
        return literalsOf(node.expression);
    }
    if (ts.isConditionalExpression(node)) {
        return [...literalsOf(node.whenTrue), ...literalsOf(node.whenFalse)];
    }
    if (ts.isBinaryExpression(node)) {
        const isChoice = [
            ts.SyntaxKind.QuestionQuestionToken,
            ts.SyntaxKind.BarBarToken,
            ts.SyntaxKind.PlusToken,
        ].includes(node.operatorToken.kind);
        const isGuard = node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
        if (isChoice) return [...literalsOf(node.left), ...literalsOf(node.right)];
        if (isGuard) return literalsOf(node.right);
    }
    return [];
}

/** Calls whose sentence stays with the developer. */
const UNREAD_CALL = /^(?:console\.\w+|Error|TypeError|RangeError|assert)$/;

/** A capitalised sentence of two words or more, wherever it stands: a table of labels, a returned text. */
function isSentence(node: ts.Node): node is ts.StringLiteralLike {
    if (!ts.isStringLiteralLike(node)) return false;
    if (!/^[A-Z][a-z]+(?:[ ,:][^\n]*)? [a-zA-Z]/.test(node.text)) return false;
    const parent = node.parent;
    // `t('key', { defaultValue })`: the bundles hold the text, this copy is never shown.
    const isUnusedDefault =
        ts.isPropertyAssignment(parent) && parent.name.getText() === 'defaultValue';
    if (isUnusedDefault) return false;
    const isCall = ts.isCallExpression(parent) || ts.isNewExpression(parent);
    return !isCall || !UNREAD_CALL.test(parent.expression.getText());
}

function readValue(node: ts.Node): ts.Node | undefined {
    if (ts.isJsxAttribute(node)) {
        if (!READ_NAMES.has(node.name.getText())) return undefined;
        const value = node.initializer;
        return value && ts.isJsxExpression(value) ? value.expression : value;
    }
    if (ts.isPropertyAssignment(node)) {
        const name = node.name;
        const isNamed = ts.isIdentifier(name) || ts.isStringLiteral(name);
        return isNamed && READ_NAMES.has(name.text) ? node.initializer : undefined;
    }
    const isChild = ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent);
    return isChild ? node.expression : undefined;
}

/** Every English text the file shows without asking the message bundles for it. */
export function componentTexts(source: string, fileName: string): ComponentText[] {
    const file = ts.createSourceFile(
        fileName,
        source,
        ts.ScriptTarget.Latest,
        true,
        fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const found = new Map<ts.Node, ComponentText>();
    const add = (node: ts.Node, raw: string) => {
        const text = plain(raw);
        // A lone lower-case word between two tags is read; the same word as a property is a key.
        const isWordOnThePage =
            ts.isJsxText(node) && /^[\s\d(·,]*[a-z]{3,}[\s\d),:;.!?·]*$/.test(text);
        if (isMachineText(text) && !isWordOnThePage) return;
        if (NAMES.has(text) || isInsideLiteralElement(node)) return;
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        found.set(node, { line, text });
    };

    const visit = (node: ts.Node) => {
        if (ts.isJsxText(node)) add(node, node.text);
        for (const literal of literalsOf(readValue(node))) add(literal.node, literal.text);
        if (isSentence(node)) add(node, node.text);
        if (ts.isCallExpression(node) && SHOWING_CALL.test(node.expression.getText(file))) {
            const literals = node.arguments.flatMap((argument) => literalsOf(argument));
            for (const literal of literals) add(literal.node, literal.text);
        }
        ts.forEachChild(node, visit);
    };
    visit(file);

    return [...found.values()].sort((one, other) => one.line - other.line);
}
