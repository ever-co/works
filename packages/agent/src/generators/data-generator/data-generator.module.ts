import { Module } from '@nestjs/common';
import { DataGeneratorService } from './data-generator.service';
import { FacadesModule } from '../../facades/facades.module';
import { PipelineModule } from '../../pipeline/pipeline.module';
import { DatabaseModule } from '@src/database';
import { WorkOperationsModule } from '@src/work-operations';
import { WorksConfigService } from '@src/works-config/services/works-config.service';
import { WorksConfigWriterService } from '@src/works-config/services/works-config-writer.service';
import { CategoryIconModule } from '../../services/category-icon/category-icon.module';
import { KnowledgeBaseModule } from '../../services/knowledge-base.module';
import { PolicyModule } from '../../policy/policy.module';
import { SiteContentGeneratorService } from '../site-content/site-content-generator.service';

/**
 * `PolicyModule` is imported for `PullRequestGateService` (audit W3 M3):
 * both the update-mode generation PR and the source-sync PR must consult
 * the Work's quality gate before they are opened.
 *
 * `KnowledgeBaseModule` is imported for the `@Optional() KnowledgeBaseService` of
 * `SiteContentGeneratorService`: Nest resolves it only from this module's own
 * imports, so without it a blog would silently ignore the documents of its Work.
 */
@Module({
    imports: [
        FacadesModule,
        PipelineModule,
        DatabaseModule,
        WorkOperationsModule,
        CategoryIconModule,
        PolicyModule,
        KnowledgeBaseModule,
    ],
    providers: [
        DataGeneratorService,
        WorksConfigService,
        WorksConfigWriterService,
        SiteContentGeneratorService,
    ],
    exports: [DataGeneratorService],
})
export class DataGeneratorModule {}
