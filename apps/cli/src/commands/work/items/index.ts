import { Command } from 'commander';
import { exportItemsCommand } from './export';
import { importItemsCommand } from './import';
import { listItemsCommand } from './list';

export const itemsCommand = new Command('items')
    .description('Items of a Work (list, export, import)')
    .addCommand(listItemsCommand)
    .addCommand(exportItemsCommand)
    .addCommand(importItemsCommand);
