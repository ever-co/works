// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * A production build hides the message of an error thrown in a server action: the page gets
 * React's "Minified React error #441" text in its place. So client code shows a caught error
 * through `readableErrorMessage(error, fallback)` from `@/lib/readable-error-message`, never
 * through `error.message`.
 *
 * This check reads every component, every hook under `lib/hooks/` and every other 'use client'
 * file under `app/` and `lib/`, and finds each read of `.message` on a caught error: in a `catch`
 * block, in a `.catch()` callback, or after `x instanceof Error ?`. A read inside a `console.*`
 * call is logging, not a place.
 *
 * The places that were there when the check arrived are counted per file in KNOWN_PLACES. A count
 * may only go down, and the check fails until a fixed file's count is lowered or its line removed.
 */

const SRC = join(__dirname, '..', '..');

const KNOWN_PLACES: Record<string, number> = {
    'app/[locale]/(dashboard)/admin/plugins/allowlist/allowlist-manager.client.tsx': 3,
    'app/[locale]/(dashboard)/works/[id]/settings/budgets-usage/budgets-usage-client.tsx': 1,
    'components/agents/AgentAccessLevelsSection.tsx': 1,
    'components/agents/AgentCapabilitiesClient.tsx': 6,
    'components/agents/AgentFleetSection.tsx': 1,
    'components/agents/AgentGuardrailsCard.tsx': 2,
    'components/agents/AgentScorecardCard.tsx': 1,
    'components/agents/ArchiveAgentDialog.tsx': 1,
    'components/agents/ArchivedAgentsList.tsx': 1,
    'components/agents/DeleteAgentDialog.tsx': 1,
    'components/agents/NewAgentDialog.tsx': 1,
    'components/agents/SessionDetailClient.tsx': 3,
    'components/common/PromptComposer.tsx': 1,
    'components/common/RecordEditDialog.tsx': 2,
    'components/fleet/computer/tabs/OverviewTab.tsx': 1,
    'components/fleet/hub/FleetHubFrame.tsx': 1,
    'components/goals/GoalDetailClient.tsx': 6,
    'components/goals/GoalDodPanel.tsx': 2,
    'components/goals/GoalForm.tsx': 1,
    'components/goals/GoalLimitsDialog.tsx': 1,
    'components/goals/GoalWorkSection.tsx': 1,
    'components/goals/actions.ts': 1,
    'components/ideas/AssignIdeaAgentDialog.tsx': 2,
    'components/ideas/IdeaDetailClient.tsx': 3,
    'components/inbox/InboxReplyComposer.tsx': 1,
    'components/kb/workbench/KbDocumentContextMenu.tsx': 2,
    'components/kb/workbench/KbGitHistoryModal.tsx': 2,
    'components/kb/workbench/KbOriginalsPanel.tsx': 2,
    'components/kb/workbench/KbTreePanel.tsx': 1,
    'components/kb/workbench/WorkbenchUploadCoordinator.tsx': 2,
    'components/meetings/MeetingDetailClient.tsx': 4,
    'components/meetings/MeetingForm.tsx': 1,
    'components/missions/MissionAttachedWorksPanel.tsx': 3,
    'components/missions/MissionDetailClient.tsx': 6,
    'components/missions/MissionGoalsPanel.tsx': 3,
    'components/missions/MissionOutputCard.tsx': 1,
    'components/new/use-new-prompt.ts': 1,
    'components/onboarding/steps/CreateWorkStep.tsx': 1,
    'components/organizations/CreateOrganizationModal.tsx': 2,
    'components/organizations/RegisterCompanyDialog.tsx': 1,
    'components/organizations/UpgradeOrCreateDialog.tsx': 3,
    'components/plugins/form/GithubPackagesOAuthButton.tsx': 1,
    'components/plugins/form/GithubRepoWidgets.tsx': 2,
    'components/settings/McpConnectionsClient.tsx': 1,
    'components/settings/WorkAgentSettings.tsx': 7,
    'components/settings/notifications/NotificationMatrix.tsx': 1,
    'components/skills/NewSkillDialog.tsx': 1,
    'components/skills/SkillDetailClient.tsx': 7,
    'components/skills/SkillsPageClient.tsx': 1,
    'components/works/detail/AssignWorkAgentDialog.tsx': 2,
    'components/works/detail/deploy/RuntimeEnvManagement.tsx': 1,
    'components/works/detail/deploy/SubdomainManagement.tsx': 1,
    'components/works/detail/items/ItemImportWizard.tsx': 3,
    'components/works/detail/items/ItemsExportButton.tsx': 1,
    'components/works/detail/kb/KbAddDocModal.tsx': 1,
    'components/works/detail/kb/KbCitationHover.tsx': 1,
    'components/works/detail/kb/KbClassifyModal.tsx': 1,
    'components/works/detail/kb/KbSearchPalette.tsx': 1,
    'components/works/detail/kb/viewers/KbDocxViewerCanvas.tsx': 1,
    'components/works/detail/kb/viewers/KbXlsxViewerCanvas.tsx': 1,
    'components/works/detail/plugins/WorkPluginCard.tsx': 1,
    'components/works/detail/settings/actions.ts': 1,
};

const HOW_TO_FIX =
    "Write readableErrorMessage(error, t('yourFallbackKey')) from '@/lib/readable-error-message' " +
    'instead: in a production build a server action error reaches the page as "Minified React ' +
    'error #441", and the helper shows the page\'s own text then. If the reason matters to the ' +
    'person, make the action return it as a value (see updateTaskPlanningAction in ' +
    'app/actions/tasks.ts).';

function unwrap(node: ts.Expression): ts.Expression {
    let current = node;
    while (
        ts.isParenthesizedExpression(current) ||
        ts.isAsExpression(current) ||
        ts.isNonNullExpression(current) ||
        ts.isTypeAssertionExpression(current) ||
        ts.isSatisfiesExpression(current)
    ) {
        current = current.expression;
    }
    return current;
}

function isConsoleCall(node: ts.Node): boolean {
    if (!ts.isCallExpression(node)) return false;
    const callee = node.expression;
    if (!ts.isPropertyAccessExpression(callee)) return false;
    return ts.isIdentifier(callee.expression) && callee.expression.text === 'console';
}

function isInsideConsoleCall(node: ts.Node, scope: ts.Node): boolean {
    for (let parent = node.parent; parent && parent !== scope; parent = parent.parent) {
        if (isConsoleCall(parent)) return true;
    }
    return false;
}

/** The name a `.catch(callback)` callback gives the error, or null. */
function catchCallbackParameter(node: ts.CallExpression): ts.Identifier | null {
    const callee = node.expression;
    if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'catch') return null;
    const callback = node.arguments[0];
    if (!callback) return null;
    if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return null;
    const parameter = callback.parameters[0];
    if (!parameter || !ts.isIdentifier(parameter.name)) return null;
    return parameter.name;
}

/** The name an `x instanceof Error ? … : …` tests, or null. */
function instanceofErrorSubject(node: ts.ConditionalExpression): ts.Identifier | null {
    const test = unwrap(node.condition);
    if (!ts.isBinaryExpression(test)) return null;
    if (test.operatorToken.kind !== ts.SyntaxKind.InstanceOfKeyword) return null;
    if (!ts.isIdentifier(test.right) || test.right.text !== 'Error') return null;
    const subject = unwrap(test.left);
    return ts.isIdentifier(subject) ? subject : null;
}

/** Parsing takes nearly all the time of this check, so a file that cannot hold a place is not parsed. */
function mayReadCaughtMessage(source: string): boolean {
    const catchesAnError = source.includes('catch') || source.includes('instanceof');
    return catchesAnError && source.includes('message');
}

/** The 1-based lines where `source` reads `.message` on a caught error. */
function caughtErrorMessageLines(source: string, fileName: string): number[] {
    if (!mayReadCaughtMessage(source)) return [];
    const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
    const places = new Map<number, number>();

    const collectReads = (scope: ts.Node, name: string) => {
        const visit = (node: ts.Node) => {
            const isMessageRead =
                ts.isPropertyAccessExpression(node) && node.name.text === 'message';
            if (isMessageRead) {
                const target = unwrap(node.expression);
                const readsTheError = ts.isIdentifier(target) && target.text === name;
                if (readsTheError && !isInsideConsoleCall(node, scope)) {
                    const start = node.getStart(file);
                    places.set(start, file.getLineAndCharacterOfPosition(start).line + 1);
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(scope);
    };

    const visit = (node: ts.Node) => {
        if (ts.isCatchClause(node)) {
            const declaration = node.variableDeclaration;
            if (declaration && ts.isIdentifier(declaration.name)) {
                collectReads(node.block, declaration.name.text);
            }
        }
        if (ts.isCallExpression(node)) {
            const parameter = catchCallbackParameter(node);
            if (parameter) collectReads(node.arguments[0], parameter.text);
        }
        if (ts.isConditionalExpression(node)) {
            const subject = instanceofErrorSubject(node);
            if (subject) collectReads(node.whenTrue, subject.text);
        }
        ts.forEachChild(node, visit);
    };
    visit(file);

    return [...places.values()].sort((a, b) => a - b);
}

function sourceFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
            files.push(...sourceFiles(path));
            continue;
        }
        const isSource = /\.tsx?$/.test(entry.name);
        const isSpecOrTypes = /\.(spec|test)\.tsx?$|\.d\.ts$/.test(entry.name);
        if (isSource && !isSpecOrTypes) files.push(path);
    }
    return files;
}

function isClientFile(source: string): boolean {
    return /^\s*['"]use client['"]/.test(source);
}

function withSource(path: string): { path: string; source: string } {
    return { path, source: readFileSync(path, 'utf8') };
}

function clientFilesUnder(dir: string): Array<{ path: string; source: string }> {
    return sourceFiles(join(SRC, dir))
        .map(withSource)
        .filter((file) => isClientFile(file.source));
}

function isUnderHooks(path: string): boolean {
    return relative(SRC, path).split(sep).join('/').startsWith('lib/hooks/');
}

function scannedFiles(): Array<{ name: string; source: string }> {
    const components = sourceFiles(join(SRC, 'components')).map(withSource);
    const hooks = sourceFiles(join(SRC, 'lib', 'hooks')).map(withSource);
    const clientLib = clientFilesUnder('lib').filter((file) => !isUnderHooks(file.path));
    const clientPages = clientFilesUnder('app');
    return [...components, ...hooks, ...clientLib, ...clientPages].map((file) => ({
        name: relative(SRC, file.path).split(sep).join('/'),
        source: file.source,
    }));
}

/** What to change in KNOWN_PLACES for a file that now has fewer places than its count. */
function lowerCountAdvice(name: string, found: number, allowed: number): string {
    if (found === 0) {
        return `${name}: found none, counted ${allowed}: remove its line`;
    }
    return `${name}: found ${found}, counted ${allowed}: lower it to ${found}`;
}

describe('caughtErrorMessageLines', () => {
    const lines = (source: string) => caughtErrorMessageLines(source, 'Sample.tsx');

    it('finds the message of a caught error, however it is read', () => {
        const source = [
            'try { await save(); } catch (err) {',
            "    setError(err instanceof Error ? err.message : t('saveError'));",
            '    toast.error((err as Error).message);',
            '    setError(err?.message);',
            '}',
            'save().catch((error) => setError(error.message));',
            "const text = (e: unknown) => (e instanceof Error ? e.message : '');",
        ].join('\n');
        expect(lines(source)).toEqual([2, 3, 4, 6, 7]);
    });

    it('leaves logging, the helper and other messages alone', () => {
        const source = [
            'try { await save(); } catch (err) {',
            "    console.error('save failed', err.message);",
            "    setError(readableErrorMessage(err, t('saveError')));",
            '    setNotice(result.message);',
            '}',
        ].join('\n');
        expect(lines(source)).toEqual([]);
    });
});

describe('lowerCountAdvice', () => {
    it('says what to write once a file has fewer places than its count', () => {
        expect(lowerCountAdvice('components/goals/GoalForm.tsx', 1, 3)).toBe(
            'components/goals/GoalForm.tsx: found 1, counted 3: lower it to 1',
        );
        expect(lowerCountAdvice('components/goals/GoalForm.tsx', 0, 2)).toBe(
            'components/goals/GoalForm.tsx: found none, counted 2: remove its line',
        );
    });
});

let scanned: Map<string, number[]> | undefined;

/** The lines of each scanned file's places, read once for both checks below. */
function placesByFile(): Map<string, number[]> {
    if (!scanned) {
        scanned = new Map();
        for (const file of scannedFiles()) {
            scanned.set(file.name, caughtErrorMessageLines(file.source, file.name));
        }
    }
    return scanned;
}

describe('caught error messages in client code', () => {
    it('only goes down: each file shows at most its known number of raw error messages', () => {
        const findings: string[] = [];
        for (const [name, found] of placesByFile()) {
            const allowed = KNOWN_PLACES[name] ?? 0;
            if (found.length <= allowed) continue;
            const where = found.map((line) => `${name}:${line}`).join(', ');
            findings.push(`${where} (${found.length} places, ${allowed} known)`);
        }
        const report = findings.length ? `${findings.join('\n')}\n\n${HOW_TO_FIX}` : '';
        expect(report).toBe('');
    });

    it('keeps each known count at the number of places the file still has', () => {
        const advice: string[] = [];
        for (const [name, allowed] of Object.entries(KNOWN_PLACES)) {
            const found = placesByFile().get(name)?.length ?? 0;
            if (found < allowed) advice.push(lowerCountAdvice(name, found, allowed));
        }
        expect(advice.join('\n')).toBe('');
    });
});
