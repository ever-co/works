import { ConversationAttachmentResolver } from '../conversation-attachment.resolver';

/**
 * A message stores only upload references. Reading it back must describe each
 * one — name, type and the owner-gated URL that reopens it — for the person
 * who attached it, in the request's scope, without ever failing the read.
 */
describe('ConversationAttachmentResolver', () => {
    const SCOPE = { tenantId: 't1', organizationId: 'o1' };
    const PDF = 'a'.repeat(64);
    const PNG = 'b'.repeat(64);
    const GONE = 'c'.repeat(64);

    let uploads: { findOwnedBySha256s: jest.Mock };
    let resolver: ConversationAttachmentResolver;

    beforeEach(() => {
        uploads = {
            findOwnedBySha256s: jest.fn(async (shas: string[]) =>
                [
                    {
                        sha256: PDF,
                        storagePath: `u1/${PDF}.pdf`,
                        workId: null,
                        originalFilename: 'pricing.pdf',
                        mimeType: 'application/pdf',
                        fileSize: '2048',
                    },
                    {
                        sha256: PNG,
                        storagePath: `dr:w-1:u1/${PNG}.png`,
                        workId: 'w-1',
                        originalFilename: 'hero.png',
                        mimeType: 'image/png',
                    },
                ].filter((row) => shas.includes(row.sha256)),
            ),
        };
        resolver = new ConversationAttachmentResolver(uploads as any);
    });

    it('describes each attachment of a person’s message so it can be reopened', async () => {
        const message = {
            id: 'm1',
            authorType: 'user',
            authorId: 'u1',
            attachments: [{ uploadId: PDF }, { uploadId: PNG.toUpperCase() }, { uploadId: GONE }],
        };

        const [described] = await resolver.describe([message], SCOPE);

        expect(uploads.findOwnedBySha256s).toHaveBeenCalledTimes(1);
        expect(uploads.findOwnedBySha256s).toHaveBeenCalledWith([PDF, PNG, GONE], 'u1', SCOPE);
        expect(described.attachments).toEqual([
            {
                uploadId: PDF,
                filename: 'pricing.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 2048,
                url: `/api/uploads/u1/${PDF}.pdf`,
            },
            {
                uploadId: PNG.toUpperCase(),
                filename: 'hero.png',
                mimeType: 'image/png',
                sizeBytes: null,
                url: `/api/uploads/u1/${PNG}.png?workId=w-1`,
            },
            // Not readable here any more: named by nothing, opened by nothing.
            { uploadId: GONE, filename: null, mimeType: null, sizeBytes: null, url: null },
        ]);
        // The stored message is never changed.
        expect(message.attachments).toEqual([
            { uploadId: PDF },
            { uploadId: PNG.toUpperCase() },
            { uploadId: GONE },
        ]);
    });

    it('names a file as it was sent, also when the same content came earlier under another name', async () => {
        const message = {
            authorType: 'user',
            authorId: 'u1',
            attachments: [
                { uploadId: PDF, filename: 'offer for Anna.pdf' },
                { uploadId: PNG, filename: '  ' },
                { uploadId: GONE, filename: 'gone.pdf' },
            ],
        };

        const [described] = await resolver.describe([message], SCOPE);

        expect(described.attachments.map(({ filename }) => filename)).toEqual([
            'offer for Anna.pdf',
            'hero.png',
            // Not readable here any more, so its name is not shown either.
            null,
        ]);
        expect(described.attachments[0]).toMatchObject({ url: `/api/uploads/u1/${PDF}.pdf` });
    });

    it.each([undefined, null, ''])(
        'shows the name of the upload when a message has %p',
        async (filename) => {
            const message = {
                authorType: 'user',
                authorId: 'u1',
                attachments: [{ uploadId: PNG, filename }],
            };

            const [described] = await resolver.describe([message], SCOPE);

            expect(described.attachments).toEqual([
                expect.objectContaining({ uploadId: PNG, filename: 'hero.png' }),
            ]);
        },
    );

    it('looks uploads up once per author, and leaves other messages untouched', async () => {
        const plain = { id: 'm0', authorType: 'user', authorId: 'u1', attachments: null };
        const agent = {
            id: 'm2',
            authorType: 'agent',
            authorId: 'a1',
            attachments: [{ uploadId: PDF }],
        };
        const first = {
            id: 'm3',
            authorType: 'user',
            authorId: 'u1',
            attachments: [{ uploadId: PDF }],
        };
        const second = {
            id: 'm4',
            authorType: 'user',
            authorId: 'u2',
            attachments: [{ uploadId: PNG }],
        };

        const described = await resolver.describe([plain, agent, first, second]);

        expect(uploads.findOwnedBySha256s).toHaveBeenCalledTimes(2);
        expect(uploads.findOwnedBySha256s).toHaveBeenCalledWith([PDF], 'u1', undefined);
        expect(uploads.findOwnedBySha256s).toHaveBeenCalledWith([PNG], 'u2', undefined);
        expect(described[0]).toBe(plain);
        expect(described[1]).toBe(agent);
        expect(described[2].attachments?.[0]).toMatchObject({ filename: 'pricing.pdf' });
        // The owner-gated URL is minted for the person who uploaded the file.
        expect(described[3].attachments?.[0]).toMatchObject({
            url: `/api/uploads/u2/${PNG}.png?workId=w-1`,
        });
    });

    it('asks nothing when no message carries attachments', async () => {
        const rows = [{ id: 'm1', authorType: 'user', authorId: 'u1', attachments: [] }];
        await expect(resolver.describe(rows)).resolves.toEqual(rows);
        expect(uploads.findOwnedBySha256s).not.toHaveBeenCalled();
    });

    it('never fails a read because upload details could not be loaded', async () => {
        uploads.findOwnedBySha256s.mockRejectedValue(new Error('db down'));
        const rows = [
            { id: 'm1', authorType: 'user', authorId: 'u1', attachments: [{ uploadId: PDF }] },
        ];
        await expect(resolver.describe(rows, SCOPE)).resolves.toEqual(rows);
        await expect(resolver.uploadsOf(rows as any, SCOPE)).rejects.toThrow('db down');
    });

    it('finds the files to open: under the name they were sent, without the ones that are gone', async () => {
        const sentAt = new Date('2026-12-28T09:00:00Z');
        const message = {
            id: 'm1',
            authorType: 'user',
            authorId: 'u1',
            createdAt: sentAt,
            attachments: [{ uploadId: GONE }, { uploadId: PDF, filename: 'offer for Anna.pdf' }],
        };
        const byAgent = { ...message, id: 'm2', authorType: 'agent' };

        const files = await resolver.uploadsOf([message, byAgent] as any, SCOPE);

        expect(files).toEqual([
            {
                id: 'm1/2',
                sentAt,
                filename: 'offer for Anna.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 2048,
                storagePath: `u1/${PDF}.pdf`,
            },
        ]);
    });
});
