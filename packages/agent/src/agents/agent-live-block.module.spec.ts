import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ENTITIES } from '../database/database.config';
import { WorkCustomDomainRepository } from '../database/repositories/work-custom-domain.repository';
import { WorkPluginRepository } from '../plugins/repositories/work-plugin.repository';
import { PluginRegistryService } from '../plugins/services/plugin-registry.service';
import { PluginSettingsService } from '../plugins/services/plugin-settings.service';
import { PluginUsageService } from '../usage/plugin-usage.service';
import { AgentLiveBlockService } from './agent-live-block.service';
import { AgentsModule } from './agents.module';

const APP_ROOT_PROVIDERS = [
    PluginRegistryService,
    PluginSettingsService,
    WorkPluginRepository,
    PluginUsageService,
    WorkCustomDomainRepository,
];

/** What the running API supplies from its root module. */
@Global()
@Module({
    providers: APP_ROOT_PROVIDERS.map((token) => ({ provide: token, useValue: {} })),
    exports: APP_ROOT_PROVIDERS,
})
class AppRootStubModule {}

/**
 * `AgentsModule` in a real Nest container. The spec of the service builds it by
 * hand, so it can't see a missing import, and the API would refuse to start.
 */
describe('AgentsModule: what stops an Agent that nobody paused', () => {
    it('starts, and hands out the service with the account-wide cap bound', async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [
                AppRootStubModule,
                TypeOrmModule.forRoot({
                    type: 'better-sqlite3',
                    database: ':memory:',
                    entities: ENTITIES,
                    synchronize: true,
                }),
                AgentsModule,
            ],
        }).compile();

        const service = moduleRef.get(AgentLiveBlockService, { strict: false });
        expect(service).toBeInstanceOf(AgentLiveBlockService);
        const { accountBudget } = service as unknown as { accountBudget?: unknown };
        expect(accountBudget).toBeDefined();

        await moduleRef.close();
    }, 120_000);
});
