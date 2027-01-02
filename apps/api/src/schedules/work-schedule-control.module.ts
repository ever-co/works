import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '@ever-works/agent/database';
import { WORK_SCHEDULE_PORT } from '@ever-works/agent/schedules';
import { WorkModule } from '@ever-works/agent/services';
import { DataSyncModule } from '../data-sync/data-sync.module';
import { WorkScheduleControlService } from './work-schedule-control.service';

/**
 * Binds `WORK_SCHEDULE_PORT`, through which the Schedules page runs, pauses
 * and resumes the schedules a Work owns. `@Global()` for the reason
 * `FleetSchedulesApiModule` documents: the agent-side module reads the token
 * `@Optional()` and must not import the API.
 */
@Global()
@Module({
    imports: [DatabaseModule, WorkModule, DataSyncModule],
    providers: [
        WorkScheduleControlService,
        { provide: WORK_SCHEDULE_PORT, useExisting: WorkScheduleControlService },
    ],
    exports: [WORK_SCHEDULE_PORT],
})
export class WorkScheduleControlModule {}
