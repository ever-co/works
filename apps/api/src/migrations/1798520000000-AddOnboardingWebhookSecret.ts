import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * `onboarding_requests.webhookSecretEncrypted`: the secret that signs the webhooks sent to a
 * registration's `webhookUrl`, encrypted at rest.
 *
 * Nullable, so every existing registration keeps being signed as before. Portable `TableColumn`
 * DDL (CI and e2e run better-sqlite3, production Postgres), guarded so a partially applied database
 * converges. Additive only: no existing column, index or row is touched.
 */
export class AddOnboardingWebhookSecret1798520000000 implements MigrationInterface {
    name = 'AddOnboardingWebhookSecret1798520000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable('onboarding_requests');
        if (table && !table.findColumnByName('webhookSecretEncrypted')) {
            await queryRunner.addColumn(
                'onboarding_requests',
                new TableColumn({ name: 'webhookSecretEncrypted', type: 'text', isNullable: true }),
            );
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable('onboarding_requests');
        if (table?.findColumnByName('webhookSecretEncrypted')) {
            await queryRunner.dropColumn('onboarding_requests', 'webhookSecretEncrypted');
        }
    }
}
