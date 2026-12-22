import { DataSource } from 'typeorm';
import { AddOnboardingWebhookSecret1798520000000 } from '../1798520000000-AddOnboardingWebhookSecret';

describe('AddOnboardingWebhookSecret1798520000000', () => {
    let dataSource: DataSource;
    const migration = new AddOnboardingWebhookSecret1798520000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const rows = () => dataSource.query(`SELECT * FROM "onboarding_requests" ORDER BY "id"`);

    beforeEach(async () => {
        dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [] });
        await dataSource.initialize();
        await dataSource.query(
            `CREATE TABLE "onboarding_requests" ("id" varchar PRIMARY KEY NOT NULL, "webhookUrl" varchar(512))`,
        );
        await dataSource.query(
            `INSERT INTO "onboarding_requests" ("id", "webhookUrl") VALUES ('r1', 'https://hooks.example.com/a')`,
        );
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('leaves an existing registration without a secret and stores one for a new registration', async () => {
        await up();
        await dataSource.query(
            `INSERT INTO "onboarding_requests" ("id", "webhookUrl", "webhookSecretEncrypted") VALUES ('r2', 'https://hooks.example.com/b', 'enc::v1::abc')`,
        );

        expect(await rows()).toEqual([
            { id: 'r1', webhookUrl: 'https://hooks.example.com/a', webhookSecretEncrypted: null },
            {
                id: 'r2',
                webhookUrl: 'https://hooks.example.com/b',
                webhookSecretEncrypted: 'enc::v1::abc',
            },
        ]);
    });

    it('runs up, down and up again, and twice in a row, keeping the rows', async () => {
        await up();
        await up();
        await down();
        await down();
        expect(await rows()).toEqual([{ id: 'r1', webhookUrl: 'https://hooks.example.com/a' }]);
        await up();
        expect(await rows()).toEqual([
            { id: 'r1', webhookUrl: 'https://hooks.example.com/a', webhookSecretEncrypted: null },
        ]);
    });

    it('does nothing when the table does not exist yet', async () => {
        await dataSource.query(`DROP TABLE "onboarding_requests"`);
        await expect(up()).resolves.toBeUndefined();
        await expect(down()).resolves.toBeUndefined();
    });
});
