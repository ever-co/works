import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogModule } from '../activity-log/activity-log.module';
import { DatabaseModule } from '../database/database.module';
import { DomainEventsModule } from '../domain-events/domain-events.module';
import { KnowledgeDocumentReaderState } from '../entities/knowledge-document-reader-state.entity';
import { KnowledgeDocumentReaderStateRepository } from '../database/repositories/knowledge-document-reader-state.repository';
import { KnowledgeBaseModule } from './knowledge-base.module';
import { MemoryFilesModule } from './memory-files.module';
import { KnowledgeLibraryService } from './knowledge-library.service';
import { KnowledgeReaderStateService } from './knowledge-reader-state.service';
import { WorkOwnershipService } from './work-ownership.service';

/**
 * Knowledge library — the organization shelf over the Knowledge Base.
 *
 * A composition module rather than more providers on `KnowledgeBaseModule`:
 * the library needs the Knowledge Base (documents, archive / restore) AND
 * the folder tree (`MemoryFilesModule`), and neither of those modules should
 * import the other. Importing both here keeps the graph acyclic.
 *
 *  - `KnowledgeBaseModule` exports `KnowledgeBaseService` and
 *    `WorkKnowledgeDocumentRepository`;
 *  - `MemoryFilesModule` exports `MemoryFoldersService`;
 *  - `DatabaseModule` provides `WorkRepository` / `WorkMemberRepository`
 *    (for `WorkOwnershipService`, stateless, provided here the same way
 *    `KnowledgeBaseModule` provides its own instance);
 *  - `ActivityLogModule` so the `@Optional()` activity writer resolves.
 *
 * `KnowledgeReaderStateService` holds each person's read state and pins; the
 * library reaches it for every row it lists.
 */
@Module({
    imports: [
        DatabaseModule,
        ActivityLogModule,
        // EW-P3-2 — `kb.document.moved` when documents are filed or unfiled.
        DomainEventsModule,
        KnowledgeBaseModule,
        MemoryFilesModule,
        TypeOrmModule.forFeature([KnowledgeDocumentReaderState]),
    ],
    providers: [
        WorkOwnershipService,
        KnowledgeDocumentReaderStateRepository,
        KnowledgeReaderStateService,
        KnowledgeLibraryService,
    ],
    exports: [KnowledgeLibraryService, KnowledgeDocumentReaderStateRepository],
})
export class KnowledgeLibraryModule {}
