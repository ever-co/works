import { MigrationInterface, QueryRunner, Table } from 'typeorm';

/** One protected answer and its evidence share a lifetime. Never rewrite historical conversations. */
export class CreateEverSiChatResults1798510000000 implements MigrationInterface {
    name = 'CreateEverSiChatResults1798510000000';

    async up(runner: QueryRunner) {
        const parent = await runner.getTable('conversation_messages');
        const id = parent?.findColumnByName('id');
        if (!id) throw new Error('Missing conversation message table');
        const field = (name: string, length = '64') => ({ name, type: 'varchar', length });
        await runner.createTable(
            new Table({
                name: 'ever_si_chat_results',
                columns: [
                    {
                        name: 'message_id',
                        type: id.type,
                        length: id.length,
                        charset: id.charset,
                        collation: id.collation,
                        isPrimary: true,
                    },
                    field('tenant_id'),
                    field('organization_id'),
                    field('user_id'),
                    field('conversation_id'),
                    field('created', '16'),
                    { ...field('due', '16'), isNullable: true },
                    { ...field('notice', '16'), isNullable: true },
                    { name: 'lineage', type: 'text', isNullable: true },
                    { name: 'payload', type: 'text', isNullable: true },
                ],
                foreignKeys: [
                    {
                        name: 'fk_ever_si_chat_message',
                        columnNames: ['message_id'],
                        referencedTableName: 'conversation_messages',
                        referencedColumnNames: ['id'],
                        onDelete: 'CASCADE',
                    },
                ],
                indices: [
                    {
                        name: 'idx_ever_si_chat_due',
                        columnNames: ['tenant_id', 'organization_id', 'due', 'message_id'],
                    },
                    {
                        name: 'idx_ever_si_chat_active',
                        columnNames: ['tenant_id', 'organization_id', 'notice', 'message_id'],
                    },
                    {
                        name: 'idx_ever_si_chat_member',
                        columnNames: [
                            'tenant_id',
                            'organization_id',
                            'user_id',
                            'notice',
                            'message_id',
                        ],
                    },
                ],
            }),
            true,
        );
    }

    async down(): Promise<void> {
        throw new Error('Forward-only migration. Leave the protected history table in place.');
    }
}
