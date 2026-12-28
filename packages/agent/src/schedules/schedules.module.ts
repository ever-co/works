import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { ScheduleFireReader } from './schedule-fire.reader';
import { ScheduleOccurrenceService } from './schedule-occurrence.service';
import { SchedulesService } from './schedules.service';

/**
 * Schedules ("Cadence") aggregation module (spec §9).
 *
 * Read-only. `DatabaseModule` exports `TypeOrmModule.forFeature(ENTITIES)`,
 * so importing it here makes the Task / Agent / WorkSchedule / Mission /
 * Work repositories injectable into `SchedulesService` without coupling
 * to any feature-specific custom repository.
 */
@Module({
    imports: [DatabaseModule],
    providers: [SchedulesService, ScheduleFireReader, ScheduleOccurrenceService],
    exports: [SchedulesService, ScheduleOccurrenceService],
})
export class SchedulesModule {}
