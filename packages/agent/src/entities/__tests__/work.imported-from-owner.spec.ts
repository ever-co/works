import { getMetadataArgsStorage } from 'typeorm';
import { Work } from '../work.entity';

/** The owner an import made a Work from stays inside: no default read selects it. */
describe('Work.importedFromOwner', () => {
    const column = getMetadataArgsStorage().columns.find(
        (candidate) => candidate.target === Work && candidate.propertyName === 'importedFromOwner',
    );

    it('is a nullable text column of the length of an owner', () => {
        expect(column?.options).toEqual(
            expect.objectContaining({ type: 'varchar', length: 255, nullable: true }),
        );
    });

    it('is never selected by default, so no API answer and no export carries it', () => {
        expect(column?.options.select).toBe(false);
    });
});
