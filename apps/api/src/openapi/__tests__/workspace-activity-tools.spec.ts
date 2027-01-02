// The controllers are only read for their decorators, so their services are
// replaced by empty classes and the agent package is never loaded.
jest.mock('@ever-works/agent/agents', () => ({
    RunLedgerService: class RunLedgerService {},
    RunReceiptService: class RunReceiptService {},
}));
jest.mock('@ever-works/agent/activity-log', () => ({
    FeedService: class FeedService {},
    FeedInvalidCursorError: class FeedInvalidCursorError extends Error {},
    FeedTooManyAgentsError: class FeedTooManyAgentsError extends Error {},
}));
jest.mock('@ever-works/agent/schedules', () => ({
    SchedulesService: class SchedulesService {},
    ScheduleControlService: class ScheduleControlService {},
}));
jest.mock('@ever-works/agent/workspace-search', () => ({
    WorkspaceSearchService: class WorkspaceSearchService {},
}));
jest.mock('../../auth', () => ({
    AuthSessionGuard: class AuthSessionGuard {},
    CurrentUser: () => () => undefined,
}));
jest.mock('../../scope', () => ({ ScopeContextService: class ScopeContextService {} }));
jest.mock('../../scope/scope-context.service', () => ({
    ScopeContextService: class ScopeContextService {},
}));

import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { WHITELIST } from '../../../../mcp/src/openapi-tools/whitelist';
import { FeedController } from '../../activity-log/feed.controller';
import { RunsController } from '../../runs/runs.controller';
import { SchedulesController } from '../../schedules/schedules.controller';
import { WorkspaceSearchController } from '../../workspace-search/workspace-search.controller';

interface DescribedParameter {
    name: string;
    in: string;
    required?: boolean;
    schema?: { type?: string };
}

/**
 * The MCP server builds each tool from the API's own description. A route that
 * was renamed drops its tool with a log line nobody reads, and a filter that is
 * described as required makes an assistant invent a value for it.
 */
describe('Workspace activity tools of the MCP server', () => {
    const CONTROLLERS = [
        FeedController,
        RunsController,
        SchedulesController,
        WorkspaceSearchController,
    ];
    const PREFIXES = ['/api/feed', '/api/runs', '/api/schedules', '/api/workspace-search'];
    const TOOLS = WHITELIST.filter((entry) =>
        PREFIXES.some((prefix) => entry.path.startsWith(prefix)),
    );

    let app: INestApplication;
    let document: OpenAPIObject;

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({ controllers: CONTROLLERS })
            .useMocker(() => ({}))
            .compile();
        app = moduleRef.createNestApplication({ logger: false });
        document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
    });

    afterAll(async () => {
        await app?.close();
    });

    const parametersOf = (path: string): DescribedParameter[] => {
        const operation = document.paths[path]?.get;
        return (operation?.parameters ?? []) as DescribedParameter[];
    };

    it('finds every whitelisted route in the API description', () => {
        const missing = TOOLS.filter((tool) => !document.paths[tool.path]?.get);
        expect(TOOLS).toHaveLength(7);
        expect(missing).toEqual([]);
    });

    it.each(TOOLS.map((tool) => [tool.toolName, tool.path]))(
        '%s demands no query filter',
        (_toolName, path) => {
            const demanded = parametersOf(path as string)
                .filter((parameter) => parameter.in === 'query' && parameter.required !== false)
                .map((parameter) => parameter.name);
            expect(demanded).toEqual([]);
        },
    );

    it('describes the filters the tool texts name', () => {
        const namesOf = (path: string) => parametersOf(path).map((parameter) => parameter.name);
        expect(namesOf('/api/workspace-search')).toEqual(expect.arrayContaining(['q', 'kinds']));
        expect(namesOf('/api/feed')).toEqual(
            expect.arrayContaining(['agentIds', 'kinds', 'failedOnly', 'cursor']),
        );
        expect(namesOf('/api/runs')).toEqual(
            expect.arrayContaining(['granularity', 'date', 'timezone', 'agentId', 'status', 'q']),
        );
        expect(namesOf('/api/runs/{runId}/receipt')).toEqual(['runId']);
        expect(namesOf('/api/schedules/page')).toEqual(
            expect.arrayContaining(['status', 'health', 'agentId', 'cursor']),
        );
    });

    it('takes the feed filters in the form the text of list_feed names', () => {
        const typeOf = (name: string) =>
            parametersOf('/api/feed').find((parameter) => parameter.name === name)?.schema?.type;
        expect(typeOf('agentIds')).toBe('string');
        expect(typeOf('kinds')).toBe('array');
    });
});
