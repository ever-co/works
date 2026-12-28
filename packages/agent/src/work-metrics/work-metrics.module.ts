import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { WorkOwnershipService } from '../services/work-ownership.service';
import { WorkMetricsReaderService } from './work-metrics-reader.service';
import { WorkMetricsService } from './work-metrics.service';

/**
 * The platform's own numbers about one Work, which `MetricsFacadeService` serves to Goals as the
 * built-in source `work-metrics` and the API to the tiles of the Work's Overview.
 *
 * Import direction: `FacadesModule` → here → `DatabaseModule`. Nothing here imports the facade
 * layer, so the graph stays acyclic. `WorkOwnershipService` is provided locally because its two
 * repositories come from `DatabaseModule`, like in `ComparisonGeneratorModule`.
 */
@Module({
    imports: [DatabaseModule],
    providers: [WorkOwnershipService, WorkMetricsReaderService, WorkMetricsService],
    exports: [WorkMetricsReaderService, WorkMetricsService],
})
export class WorkMetricsModule {}
