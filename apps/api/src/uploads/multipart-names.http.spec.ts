// Real multipart requests against the real controllers and a real Nest app. Only what stands
// behind the controllers is a double, so the agent barrels just have to name the classes.
jest.mock('@ever-works/agent/services', () => ({
    KnowledgeBaseService: class KnowledgeBaseService {},
    KnowledgeLibraryService: class KnowledgeLibraryService {},
    MemoryFilesService: class MemoryFilesService {},
    MemoryFoldersService: class MemoryFoldersService {},
    MemoryFolderSyncService: class MemoryFolderSyncService {},
}));
jest.mock('@ever-works/agent/database', () => ({
    OrganizationMemberRepository: class OrganizationMemberRepository {},
    OrganizationRepository: class OrganizationRepository {},
    TenantRepository: class TenantRepository {},
    UserRepository: class UserRepository {},
    UserUploadRepository: class UserUploadRepository {},
    WorkKnowledgeUploadRepository: class WorkKnowledgeUploadRepository {},
    WorkRepository: class WorkRepository {},
    ownershipScopeMatches: () => true,
}));
jest.mock('@ever-works/agent/dto', () => ({
    CreateKbDocumentDto: class CreateKbDocumentDto {},
    CreateKbTagDto: class CreateKbTagDto {},
    CreateKbUploadDto: class CreateKbUploadDto {},
    KbDocumentQueryDto: class KbDocumentQueryDto {},
    LockKbDocumentDto: class LockKbDocumentDto {},
    RestoreKbDocumentDto: class RestoreKbDocumentDto {},
    TransitionKbDecisionStatusDto: class TransitionKbDecisionStatusDto {},
    UpdateKbDocumentDto: class UpdateKbDocumentDto {},
    UpdateKbTagDto: class UpdateKbTagDto {},
}));
jest.mock('../auth/decorators/user.decorator', () => {
    const { createParamDecorator } = jest.requireActual('@nestjs/common');
    return { CurrentUser: createParamDecorator(() => ({ userId: 'u-1' })) };
});
jest.mock('../auth', () => ({
    AuthSessionGuard: class AuthSessionGuard {
        canActivate() {
            return true;
        }
    },
    CurrentUser: jest.requireMock('../auth/decorators/user.decorator').CurrentUser,
}));
jest.mock('../auth/services/anonymous-auth.service', () => ({
    AnonymousAuthService: class AnonymousAuthService {},
}));
jest.mock('../auth/services/api-key.service', () => ({ ApiKeyService: class ApiKeyService {} }));
jest.mock('../auth/providers/auth-provider.abstract', () => ({
    AuthProvider: class AuthProvider {},
}));
jest.mock('../scope', () => ({
    ScopeContextService: jest.requireActual('../scope/scope-context.service').ScopeContextService,
}));
jest.mock('./uploads.service', () => ({ UploadsService: class UploadsService {} }));
jest.mock('../organizations/organization-membership.service', () => ({
    OrganizationMembershipService: class OrganizationMembershipService {},
}));

import { readdirSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { KnowledgeBaseService } from '@ever-works/agent/services';
import { UserUploadRepository } from '@ever-works/agent/database';
import { MemoryFilesController } from '../memory-files/memory-files.controller';
import { KbController } from '../works/kb.controller';
import { MultipartNamesModule } from './multipart-names.module';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

const WORK_ID = '00000000-0000-4000-8000-000000000001';
const UPLOAD_ID = '00000000-0000-4000-8000-000000000002';

const ROUTES = [
    '/api/uploads/file',
    '/api/memory/files/upload',
    `/api/works/${WORK_ID}/kb/uploads`,
];
const NAMES = [
    'plan.png',
    'план сада.png',
    'grüner Garten.png',
    'مخطط الحديقة.png',
    '庭の計画.png',
    '🌱 garden 👩‍🌾.png',
];

/** The feature modules never import the names module themselves, exactly as in the API. */
@Module({ controllers: [UploadsController] })
class UploadsFeature {}
@Module({ controllers: [MemoryFilesController] })
class MemoryFeature {}
@Module({ controllers: [KbController] })
class KbFeature {}

describe('file names of multipart uploads', () => {
    let app: INestApplication;
    let origin: string;
    const saveFile = jest.fn();
    const readFile = jest.fn();
    const createUpload = jest.fn();
    const getUploadBytes = jest.fn();
    const findByIdOwned = jest.fn();

    beforeAll(async () => {
        const doubles = new Map<unknown, object>([
            [UploadsService, { saveFile, readFile }],
            [KnowledgeBaseService, { createUpload, getUploadBytes }],
            [UserUploadRepository, { findByIdOwned }],
        ]);
        const scopeContext = {
            getScope: () => ({ tenantId: null, organizationId: null }),
            getOrganizationId: () => null,
        };
        const moduleRef = await Test.createTestingModule({
            imports: [MultipartNamesModule, UploadsFeature, MemoryFeature, KbFeature],
        })
            .useMocker((token) => doubles.get(token) ?? scopeContext)
            .compile();
        app = moduleRef.createNestApplication();
        await app.listen(0, '127.0.0.1');
        const { port } = app.getHttpServer().address() as AddressInfo;
        origin = `http://127.0.0.1:${port}`;
    });

    afterAll(async () => {
        await app.close();
    });

    beforeEach(() => {
        jest.clearAllMocks();
        saveFile.mockResolvedValue({ hash: 'sha-1' });
        createUpload.mockResolvedValue({ upload: { id: UPLOAD_ID } });
    });

    /** The name the service behind the route was given. */
    function receivedName(): string {
        const [saved] = saveFile.mock.calls;
        if (saved) return saved[1].originalname;
        return createUpload.mock.calls[0][0].file.originalFilename;
    }

    /** A request written byte by byte, for clients that are not browsers. */
    async function sendWithFilename(route: string, filename: Buffer): Promise<void> {
        const head = Buffer.from('--b\r\nContent-Disposition: form-data; name="file"; ');
        const tail = Buffer.from('\r\nContent-Type: text/plain\r\n\r\nx\r\n--b--\r\n');
        const response = await fetch(`${origin}${route}`, {
            method: 'POST',
            headers: { 'Content-Type': 'multipart/form-data; boundary=b' },
            body: Buffer.concat([head, filename, tail]),
        });
        expect(response.status).toBe(201);
    }

    describe.each(ROUTES)('POST %s', (route) => {
        it.each(NAMES)('stores %s the way a browser sends it', async (name) => {
            const form = new FormData();
            form.append('file', new Blob(['x'], { type: 'text/plain' }), name);

            const response = await fetch(`${origin}${route}`, { method: 'POST', body: form });

            expect(response.status).toBe(201);
            expect(receivedName()).toBe(name);
        });

        it.each(NAMES)('stores %s from a client that names its charset', async (name) => {
            const encoded = encodeURIComponent(name);
            const parameters = `filename="plain.png"; filename*=UTF-8''${encoded}`;

            await sendWithFilename(route, Buffer.from(parameters));

            expect(receivedName()).toBe(name);
        });

        it('stores the name of a client that writes Latin-1', async () => {
            await sendWithFilename(route, Buffer.from('filename="grüner Garten.png"', 'latin1'));

            expect(receivedName()).toBe('grüner Garten.png');
        });

        it('does not store a character that disguises the name', async () => {
            await sendWithFilename(route, Buffer.from('filename="photo\u202egnp.exe"'));

            expect(receivedName()).toBe('photo_gnp.exe');
        });

        it('still drops the folders a client puts before the name', async () => {
            await sendWithFilename(route, Buffer.from('filename="../../план/../сад.png"'));

            expect(receivedName()).toBe('сад.png');
        });
    });

    describe('downloads under a stored name', () => {
        function nameIn(response: Response): string {
            const header = response.headers.get('content-disposition') ?? '';
            const full = /filename\*=UTF-8''(.+)$/.exec(header);
            if (full) return decodeURIComponent(full[1]);
            return /filename="(.+)"$/.exec(header)?.[1] ?? '';
        }

        async function downloadFromFiles(storedName: string): Promise<Response> {
            const row = { storagePath: 'u-1/a.png', originalFilename: storedName };
            findByIdOwned.mockResolvedValue(row);
            readFile.mockResolvedValue({ buffer: Buffer.from('x'), mimeType: 'image/png' });
            return fetch(`${origin}/api/memory/files/${UPLOAD_ID}/download?source=upload`);
        }

        async function downloadFromKnowledgeBase(storedName: string): Promise<Response> {
            const stored = { buffer: Buffer.from('x'), mimeType: 'image/png' };
            getUploadBytes.mockResolvedValue({ ...stored, filename: storedName });
            return fetch(`${origin}/api/works/${WORK_ID}/kb/uploads/${UPLOAD_ID}/download`);
        }

        /** The name as every upload before this reading stored it: one character per byte. */
        function storedAsBytes(name: string): string {
            return Buffer.from(name, 'utf8').toString('latin1');
        }

        describe.each([
            ['the Files area', downloadFromFiles],
            ['a knowledge base', downloadFromKnowledgeBase],
        ])('from %s', (_area, download) => {
            it.each(NAMES)('serves %s', async (name) => {
                const response = await download(name);

                expect(response.status).toBe(200);
                expect(nameIn(response)).toBe(name);
            });

            it.each(NAMES)('serves %s when an older upload stored it as bytes', async (name) => {
                const response = await download(storedAsBytes(name));

                expect(response.status).toBe(200);
                expect(nameIn(response)).toBe(name);
            });
        });

        it('reads an older long name before it cuts it', async () => {
            const response = await downloadFromFiles(storedAsBytes('庭'.repeat(300)));

            expect(nameIn(response)).toBe('庭'.repeat(200));
        });
    });
});

describe('every multipart route of the API', () => {
    const root = join(__dirname, '..');
    const sources = readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
        .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));
    const uploadRoutes = sources.filter(({ text }) => /\bFiles?Interceptor\(/.test(text));

    it('is served by an app that loads the names module', () => {
        const apiModule = sources.find(({ file }) => file === 'api.module.ts');
        expect(apiModule?.text).toMatch(/^ {8}MultipartNamesModule,$/m);
    });

    it('keeps the shared reading of names, which its own filter would replace', () => {
        expect(uploadRoutes.length).toBeGreaterThan(0);
        const withOwnFilter = uploadRoutes.filter(({ text }) => /\bfileFilter\b/.test(text));
        expect(withOwnFilter.map(({ file }) => file)).toEqual([]);
    });

    it('reads multipart requests through the interceptor, never with the library itself', () => {
        const direct = sources.filter(({ text }) => /from '(multer|busboy)'/.test(text));
        expect(direct.map(({ file }) => file)).toEqual([]);
    });
});
