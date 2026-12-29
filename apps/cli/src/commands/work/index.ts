import { Command } from 'commander';
import { createCommand } from './create';
import { importCommand } from './import';
import { listCommand } from './list';
import { generateCommand } from './generate';
import { updateCommand } from './update';
import { itemsCommand } from './items';
import { submitItemCommand } from './submit-item';
import { removeItemCommand } from './remove-item';
import { regenerateMarkdownCommand } from './regenerate-markdown';
import { updateWebsiteCommand } from './update-website';
import { deployCommand } from './deploy';
import { deleteCommand } from './delete';
import { statusCommand } from './status';
import { pluginsCommand } from './plugins';
import { registerCommand } from './register';

export const workCommand = new Command('work')
    .description('Work management commands')
    .addCommand(createCommand)
    .addCommand(importCommand)
    .addCommand(listCommand)
    .addCommand(generateCommand)
    .addCommand(updateCommand)
    .addCommand(itemsCommand)
    .addCommand(submitItemCommand)
    .addCommand(removeItemCommand)
    .addCommand(regenerateMarkdownCommand)
    .addCommand(updateWebsiteCommand)
    .addCommand(deployCommand)
    .addCommand(deleteCommand)
    .addCommand(statusCommand)
    .addCommand(pluginsCommand)
    .addCommand(registerCommand)
    .action(() => {
        console.log('Available work commands:');
        console.log('  create              - Create a new Work');
        console.log('  import              - Make a Work from a repository you already have');
        console.log('  list                - List all Works');
        console.log('  generate            - Generate data and create a repository for a Work');
        console.log('  update              - Update a Work and its repository');
        console.log('  items               - List, export or import the items of a Work');
        console.log('  submit-item         - Submit an item to a Work');
        console.log('  remove-item         - Remove an item from a Work');
        console.log('  regenerate-markdown - Regenerate readme markdown file for a Work');
        console.log('  update-website      - Update the website repository for a Work');
        console.log('  deploy              - Deploy the website for a Work');
        console.log('  delete              - Delete a Work');
        console.log('  status              - Check the status of a Work');
        console.log('  plugins             - Manage plugins for a Work');
        console.log(
            '  register            - Zero-friction registration from a .works/works.yml repo',
        );
        console.log('\nUse "work <command> --help" for more information about a command.');
    });
