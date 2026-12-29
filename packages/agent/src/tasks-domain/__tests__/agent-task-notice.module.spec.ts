import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentTaskFailedListener } from '@src/agents/agent-task-failed.listener';
import { BudgetGuardService } from '@src/budgets/budget-guard.service';
import { ENTITIES } from '@src/database/database.config';
import { AgentRepository } from '@src/database/repositories/agent.repository';
import { TaskRepository } from '@src/database/repositories/task.repository';
import { WorkCustomDomainRepository } from '@src/database/repositories/work-custom-domain.repository';
import { EverWorksK8sDeployProvider } from '@src/ever-works-providers/ever-works-k8s-deploy.provider';
import { DefaultInboundEmailDispatcher } from '@src/notifications/default-inbound-email-dispatcher.service';
import { NotificationService } from '@src/notifications/notification.service';
import { WorkPluginRepository } from '@src/plugins/repositories/work-plugin.repository';
import { PluginRegistryService } from '@src/plugins/services/plugin-registry.service';
import { PluginSettingsService } from '@src/plugins/services/plugin-settings.service';
import { PluginUsageService } from '@src/usage/plugin-usage.service';
import { AgentTaskNoticeService } from '../agent-task-notice.service';
import { TaskRunDenormService } from '../task-run-denorm.service';
import { TaskTransitionService } from '../task-transition.service';
import { TasksDomainModule } from '../tasks.module';
import { UnreadRunMessagesService } from '../unread-run-messages.service';

/** Same app-root stubs as `task-lifecycle-posts.module.spec.ts`. */
const APP_ROOT_PROVIDERS = [
    PluginRegistryService,
    PluginSettingsService,
    PluginUsageService,
    BudgetGuardService,
    WorkPluginRepository,
    WorkCustomDomainRepository,
    EverWorksK8sDeployProvider,
];

@Global()
@Module({
    providers: APP_ROOT_PROVIDERS.map((token) => ({ provide: token, useValue: {} })),
    exports: APP_ROOT_PROVIDERS,
})
class AppRootStubModule {}

/**
 * The notices are injected as optional, so a module that cannot reach one still
 * starts and says nothing. The unit tests build the services by hand and do not
 * see it.
 */
describe('TasksDomainModule: what an Agent did reaches the owner', () => {
    let moduleRef: TestingModule;

    beforeAll(async () => {
        moduleRef = await Test.createTestingModule({
            imports: [
                AppRootStubModule,
                TypeOrmModule.forRoot({
                    type: 'better-sqlite3',
                    database: ':memory:',
                    entities: ENTITIES,
                    synchronize: true,
                }),
                TasksDomainModule,
            ],
        }).compile();
    });

    afterAll(async () => {
        await moduleRef?.close();
    });

    function partsOf(token: Parameters<TestingModule['get']>[0]): Record<string, unknown> {
        return moduleRef.get(token, { strict: false });
    }

    it('gives the listener of failed runs the Tasks and the notifications', () => {
        const listener = partsOf(AgentTaskFailedListener);

        expect(listener.tasks instanceof TaskRepository).toBe(true);
        expect(listener.notifications instanceof NotificationService).toBe(true);
    });

    it('lets a move of a Task and the end of a run tell the owner', () => {
        const notices = moduleRef.get(AgentTaskNoticeService);

        expect(partsOf(TaskTransitionService).agentTaskNotices === notices).toBe(true);
        expect(partsOf(TaskRunDenormService).agentTaskNotices === notices).toBe(true);
    });

    it('lets the end of a run pass on what the run did not read', () => {
        const unreadMessages = moduleRef.get(UnreadRunMessagesService, { strict: false });

        expect(partsOf(TaskRunDenormService).unreadMessages === unreadMessages).toBe(true);
    });

    it('lets the notification about an email name the Agent', () => {
        const dispatcher = partsOf(DefaultInboundEmailDispatcher);

        expect(dispatcher.agents instanceof AgentRepository).toBe(true);
        expect(dispatcher.notifications instanceof NotificationService).toBe(true);
    });
});
