import 'reflect-metadata';
import { AgentRunService } from '../agent-run.service';
import { AgentsModule } from '../agents.module';
import { RunScopeDescriptionService } from '../run-scope-description.service';
import { MemoryFactRecallService } from '../../services/memory-fact-recall.service';
import { MemoryFactsModule } from '../../services/memory-facts.module';

/**
 * What a run is told comes from optional services: one that is not bound takes
 * its text out of every prompt, and nothing fails. This pins the binding.
 */
describe('AgentsModule: what a run is told', () => {
    const asked: unknown[] = Reflect.getMetadata('design:paramtypes', AgentRunService);
    const imported: unknown[] = Reflect.getMetadata('imports', AgentsModule);
    const provided: unknown[] = Reflect.getMetadata('providers', AgentsModule);

    it('gives a run the facts of the Memory page', () => {
        const exported: unknown[] = Reflect.getMetadata('exports', MemoryFactsModule);

        expect(asked).toContain(MemoryFactRecallService);
        expect(imported).toContain(MemoryFactsModule);
        expect(exported).toContain(MemoryFactRecallService);
    });

    it('gives a run what its Mission, Idea or Work is about', () => {
        expect(asked).toContain(RunScopeDescriptionService);
        expect(provided).toContain(RunScopeDescriptionService);
    });
});
