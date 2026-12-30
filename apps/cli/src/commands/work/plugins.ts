import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import inquirer from 'inquirer';
import { getApiService } from '../../services/api.service';
import {
    addScriptOptions,
    CommandRefusal,
    confirmAction,
    missingOption,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { canAsk } from '../../utils/terminal';
import { PluginSettingsPromptService } from '../plugins/plugin-settings-prompt.service';
import { getVisibleProperties, splitSettingsBySecret } from '@ever-works/plugin/api';
import type {
    WorkPluginListResponse,
    WorkPluginResponse,
    SettingScopeApi,
} from '@ever-works/plugin/api';
import { addWorkArgument, runOnWork, type WorkContext } from './open-work';

interface WorkPluginsOptions extends ScriptOptions {
    enable?: string;
    disable?: string;
    capability?: string;
}

function getActiveCapabilities(plugin: WorkPluginResponse): string[] {
    return plugin.activeCapabilities ?? [];
}

function getDefaultActiveCapability(plugin: WorkPluginResponse): string | undefined {
    const activeCapabilities = getActiveCapabilities(plugin);
    return plugin.capabilities?.find((capability) => activeCapabilities.includes(capability));
}

async function loadPlugins(workId: string): Promise<WorkPluginListResponse> {
    const spinner = ora('Loading Work plugins...').start();
    try {
        const response = await getApiService().getWorkPlugins(workId);
        spinner.succeed(`Found ${response.plugins.length} plugins`);
        return response;
    } catch (error) {
        spinner.fail('Failed to load the plugins of the Work');
        throw error;
    }
}

/** Never the settings: they can hold keys. */
function describePlugin(plugin: WorkPluginResponse) {
    return {
        id: plugin.pluginId,
        name: plugin.name,
        category: plugin.category,
        enabled: plugin.enabled,
        enabledForWork: plugin.workEnabled,
        capabilities: plugin.capabilities ?? [],
        activeCapabilities: getActiveCapabilities(plugin),
    };
}

/** The plugin named with an option, undefined without the option. */
function findPlugin(
    plugins: WorkPluginResponse[],
    id: string | undefined,
    option: string,
): WorkPluginResponse | undefined {
    if (id === undefined) {
        return undefined;
    }
    const plugin = plugins.find((candidate) => candidate.pluginId === id);
    if (!plugin) {
        throw new CommandRefusal(
            'not_found',
            `${option}: this Work has no plugin "${id}". Without an option the command shows their ids.`,
            { option },
        );
    }
    return plugin;
}

function readCapability(
    plugin: WorkPluginResponse,
    options: WorkPluginsOptions,
): string | undefined {
    const capabilities = plugin.capabilities ?? [];
    const names = capabilities.join(', ');
    if (options.capability === undefined) {
        const isChoiceOpen = capabilities.length > 1 && !canAsk(Boolean(options.json));
        if (isChoiceOpen) {
            const message = `"${plugin.name}" can do several things. Choose one with --capability: ${names}.`;
            throw missingOption('--capability', message);
        }
        return undefined;
    }
    if (!capabilities.includes(options.capability)) {
        const message = `--capability: "${plugin.name}" has no capability "${options.capability}". It has: ${names}.`;
        throw new CommandRefusal('invalid', message, { option: '--capability' });
    }
    return options.capability;
}

/** What the plugin does for the Work, when the command line has to say it. */
function readNamedCapability(
    plugin: WorkPluginResponse,
    options: WorkPluginsOptions,
): string | undefined {
    const isNeeded = !plugin.workEnabled || options.capability !== undefined;
    if (!isNeeded) {
        return undefined;
    }
    return readCapability(plugin, options);
}

async function enableNamedPlugin(
    workId: string,
    plugin: WorkPluginResponse,
    capability: string | undefined,
): Promise<void> {
    if (!plugin.workEnabled) {
        await handleWorkEnable(workId, plugin, capability);
        return;
    }
    if (capability) {
        await setCapability(workId, plugin, capability);
    }
}

/** False when the person said no. */
async function confirmDisabling(
    plugin: WorkPluginResponse,
    options: WorkPluginsOptions,
): Promise<boolean> {
    if (plugin.systemPlugin) {
        const message = `"${plugin.name}" is always on and cannot be disabled.`;
        throw new CommandRefusal('operation_failed', message);
    }
    const message = `Disable "${plugin.name}" for this Work?`;
    return confirmAction({ message, default: false }, options);
}

/**
 * The changes named with `--enable` and `--disable`. False when the person said no. Everything is
 * checked and confirmed before the first change, so a refusal never leaves half of it done.
 */
async function changeNamedPlugins(
    workId: string,
    plugins: WorkPluginResponse[],
    options: WorkPluginsOptions,
): Promise<boolean> {
    const toEnable = findPlugin(plugins, options.enable, '--enable');
    const toDisable = findPlugin(plugins, options.disable, '--disable');
    const capability = toEnable && readNamedCapability(toEnable, options);
    if (toDisable?.workEnabled) {
        const isConfirmed = await confirmDisabling(toDisable, options);
        if (!isConfirmed) {
            return false;
        }
    }

    if (toEnable) {
        await enableNamedPlugin(workId, toEnable, capability);
    }
    if (toDisable?.workEnabled) {
        await disableForWork(workId, toDisable);
    }
    return true;
}

function printActiveProviders({ capabilityProviders }: WorkPluginListResponse, print: Print): void {
    const providers = Object.entries(capabilityProviders ?? {});
    if (providers.length === 0) {
        return;
    }
    print(chalk.cyan.bold('\n  Active Providers'));
    print(chalk.gray('  ' + '─'.repeat(50)));
    for (const [capability, provider] of providers) {
        print(`  ${chalk.white(capability)} → ${chalk.blue(provider)}`);
    }
}

function printPlugins(plugins: WorkPluginResponse[], print: Print): void {
    print('');
    plugins.forEach((plugin) => {
        print(`${formatPluginLine(plugin)} ${chalk.gray(`(${plugin.pluginId})`)}`);
    });
}

async function manageWorkPlugins(
    { work, json, print }: WorkContext,
    options: WorkPluginsOptions,
): Promise<object | null> {
    if (options.capability !== undefined && options.enable === undefined) {
        const message = '--capability needs the plugin it is for: add --enable <plugin>.';
        throw missingOption('--enable', message);
    }

    let response = await loadPlugins(work.id);
    const isChange = options.enable !== undefined || options.disable !== undefined;
    if (isChange) {
        const isDone = await changeNamedPlugins(work.id, response.plugins, options);
        if (!isDone) {
            return null;
        }
        response = await getApiService().getWorkPlugins(work.id);
    }

    const { plugins } = response;
    const listing = {
        id: work.id,
        slug: work.slug,
        activeProviders: response.capabilityProviders ?? {},
        plugins: plugins.map(describePlugin),
    };
    if (isChange) {
        return listing;
    }
    if (plugins.length === 0) {
        print(chalk.yellow('\nNo plugins configured for this Work.'));
        return listing;
    }

    printActiveProviders(response, print);
    if (canAsk(json)) {
        await showWorkPluginList(work.id, plugins);
    } else {
        printPlugins(plugins, print);
    }
    return listing;
}

const command = addWorkArgument(new Command('plugins').description('Manage plugins for a Work'))
    .option('--enable <plugin>', 'Enable this plugin for the Work')
    .option('--capability <name>', 'What the plugin of --enable does for the Work')
    .option('--disable <plugin>', 'Disable this plugin for the Work');

export const pluginsCommand = addScriptOptions(command).action(
    async (reference: string | undefined, options: WorkPluginsOptions) => {
        await runOnWork({ title: 'Work Plugins', reference, options, need: 'edit' }, (context) =>
            manageWorkPlugins(context, options),
        );
    },
);

function formatPluginLine(plugin: WorkPluginResponse): string {
    const dirStatus = plugin.workEnabled ? chalk.green('●') : chalk.gray('○');
    const activeCapabilities = getActiveCapabilities(plugin);
    const capability = activeCapabilities.length
        ? chalk.blue(` [${activeCapabilities.join(', ')}]`)
        : '';
    return `${dirStatus} ${plugin.name}${capability} ${chalk.gray(`— ${plugin.category}`)}`;
}

async function showWorkPluginList(
    workId: string,
    plugins: WorkPluginResponse[],
    clear = false,
): Promise<void> {
    if (clear) console.clear();

    const choices: { name: string; value: string }[] = [];

    for (const plugin of plugins) {
        choices.push({ name: formatPluginLine(plugin), value: plugin.pluginId });
    }

    choices.push(new inquirer.Separator('') as any);
    choices.push({ name: chalk.gray('← Exit'), value: '__exit__' });

    const { selectedPlugin } = await inquirer.prompt([
        {
            type: 'list',
            name: 'selectedPlugin',
            message: 'Select a plugin to manage:',
            choices,
            pageSize: 20,
        },
    ]);

    if (selectedPlugin === '__exit__') return;

    const plugin = plugins.find((p) => p.pluginId === selectedPlugin)!;
    await showWorkPluginActions(workId, plugin, true);
}

async function showWorkPluginActions(
    workId: string,
    plugin: WorkPluginResponse,
    clear = false,
): Promise<void> {
    if (clear) console.clear();

    const apiService = getApiService();

    // Display plugin info
    console.log(chalk.cyan.bold(`\n  ${plugin.name}`));
    console.log(chalk.gray('  ' + '─'.repeat(50)));
    console.log(`  ${chalk.gray('ID:')}        ${plugin.pluginId}`);
    console.log(`  ${chalk.gray('Category:')}  ${plugin.category}`);
    console.log(
        `  ${chalk.gray('User:')}      ${plugin.enabled ? chalk.green('Enabled') : chalk.gray('Disabled')}`,
    );
    console.log(
        `  ${chalk.gray('Work:')} ${plugin.workEnabled ? chalk.green('Enabled') : chalk.gray('Disabled')}`,
    );
    const activeCapabilities = getActiveCapabilities(plugin);
    if (activeCapabilities.length > 0) {
        console.log(`  ${chalk.gray('Capabilities:')} ${activeCapabilities.join(', ')}`);
    }
    console.log('');

    // Build action choices
    const actions: { name: string; value: string }[] = [];

    if (!plugin.systemPlugin) {
        if (plugin.workEnabled) {
            actions.push({ name: 'Disable for Work', value: 'disable' });
        } else {
            actions.push({ name: 'Enable for Work', value: 'enable' });
        }
    }

    if (plugin.capabilities?.length > 1) {
        actions.push({ name: 'Set active capability', value: 'capability' });
    }

    if (plugin.settingsSchema) {
        const scopes: SettingScopeApi[] = ['global', 'work'];
        const visibleProps = getVisibleProperties(plugin.settingsSchema, scopes);
        if (Object.keys(visibleProps).length > 0) {
            if (plugin.workEnabled) {
                actions.push({ name: 'Configure Work settings', value: 'settings' });
            } else {
                actions.push({
                    name: chalk.gray('Configure Work settings (enable plugin first)'),
                    value: 'settings_disabled',
                });
            }
        }
    }

    actions.push({ name: chalk.gray('← Back'), value: 'back' });

    const { action } = await inquirer.prompt([
        {
            type: 'list',
            name: 'action',
            message: 'What would you like to do?',
            choices: actions,
        },
    ]);

    switch (action) {
        case 'enable':
            await handleWorkEnable(workId, plugin);
            break;
        case 'disable':
            await handleWorkDisable(workId, plugin);
            break;
        case 'capability':
            await handleSetCapability(workId, plugin);
            break;
        case 'settings':
            await handleWorkSettings(workId, plugin);
            break;
        case 'settings_disabled':
            console.log(
                chalk.yellow('\nEnable this plugin for the Work first to configure its settings.'),
            );
            break;
    }

    // Reload and navigate
    const spinner = ora('Refreshing...').start();
    const response = await apiService.getWorkPlugins(workId);
    spinner.stop();

    if (action === 'back') {
        await showWorkPluginList(workId, response.plugins, true);
    } else {
        const updatedPlugin = response.plugins.find((p) => p.pluginId === plugin.pluginId);
        if (updatedPlugin) {
            await showWorkPluginActions(workId, updatedPlugin, true);
        } else {
            await showWorkPluginList(workId, response.plugins, true);
        }
    }
}

async function handleWorkEnable(
    workId: string,
    plugin: WorkPluginResponse,
    chosenCapability?: string,
): Promise<void> {
    const apiService = getApiService();

    const data: { activeCapability?: string } = {};

    if (chosenCapability) {
        data.activeCapability = chosenCapability;
    } else if (plugin.capabilities?.length > 1) {
        const { capability } = await inquirer.prompt([
            {
                type: 'list',
                name: 'capability',
                message: 'Select active capability:',
                choices: plugin.capabilities.map((c) => ({ name: c, value: c })),
            },
        ]);
        data.activeCapability = capability;
    }

    const spinner = ora('Enabling plugin for Work...').start();
    try {
        await apiService.enableWorkPlugin(workId, plugin.pluginId, data);
        spinner.succeed(chalk.green(`"${plugin.name}" enabled for Work.`));
    } catch (error) {
        spinner.fail('Failed to enable plugin');
        throw error;
    }
}

async function handleWorkDisable(workId: string, plugin: WorkPluginResponse): Promise<void> {
    const { confirm } = await inquirer.prompt([
        {
            type: 'confirm',
            name: 'confirm',
            message: `Disable "${plugin.name}" for this Work?`,
            default: false,
        },
    ]);

    if (!confirm) {
        console.log(chalk.gray('Cancelled.'));
        return;
    }
    await disableForWork(workId, plugin);
}

async function disableForWork(workId: string, plugin: WorkPluginResponse): Promise<void> {
    const apiService = getApiService();
    const spinner = ora('Disabling plugin...').start();
    try {
        await apiService.disableWorkPlugin(workId, plugin.pluginId);
        spinner.succeed(chalk.green(`"${plugin.name}" disabled for Work.`));
    } catch (error) {
        spinner.fail('Failed to disable plugin');
        throw error;
    }
}

async function handleSetCapability(workId: string, plugin: WorkPluginResponse): Promise<void> {
    const activeCapabilities = getActiveCapabilities(plugin);
    const defaultCapability = getDefaultActiveCapability(plugin);

    const { capability } = await inquirer.prompt([
        {
            type: 'list',
            name: 'capability',
            message: 'Select active capability:',
            choices: plugin.capabilities.map((c) => ({
                name: activeCapabilities.includes(c) ? `${c} ${chalk.green('(current)')}` : c,
                value: c,
            })),
            default: defaultCapability,
        },
    ]);
    await setCapability(workId, plugin, capability);
}

async function setCapability(
    workId: string,
    plugin: WorkPluginResponse,
    capability: string,
): Promise<void> {
    const apiService = getApiService();
    const spinner = ora('Setting capability...').start();
    try {
        await apiService.setWorkPluginCapability(workId, plugin.pluginId, capability);
        spinner.succeed(chalk.green(`Active capability set to "${capability}".`));
    } catch (error) {
        spinner.fail('Failed to set capability');
        throw error;
    }
}

async function handleWorkSettings(workId: string, plugin: WorkPluginResponse): Promise<void> {
    const apiService = getApiService();

    // Fetch user-level plugin for fallback settings
    const spinner = ora('Loading settings...').start();
    const userPlugin = await apiService.getPlugin(plugin.pluginId);
    spinner.stop();

    console.log(chalk.cyan(`\nConfigure Work settings for "${plugin.name}":`));
    console.log(chalk.gray('Leave blank to inherit from user-level settings.\n'));

    const scopes: SettingScopeApi[] = ['global', 'work'];
    const { regular, secret } = splitSettingsBySecret(
        plugin.workSettings || {},
        plugin.settingsSchema!,
        scopes,
    );
    const promptService = new PluginSettingsPromptService();
    const result = await promptService.promptSettings({
        pluginId: plugin.pluginId,
        schema: plugin.settingsSchema!,
        currentSettings: regular,
        currentSecretSettings: secret,
        scope: 'work',
        scopes,
        fallbackSettings: userPlugin.settings,
    });

    if (!result) {
        console.log(chalk.yellow('Cancelled.'));
        return;
    }

    const { confirm } = await inquirer.prompt([
        {
            type: 'confirm',
            name: 'confirm',
            message: 'Save Work settings?',
            default: true,
        },
    ]);

    if (!confirm) {
        console.log(chalk.gray('Cancelled.'));
        return;
    }

    const saveSpinner = ora('Saving settings...').start();
    try {
        await apiService.updateWorkPluginSettings(workId, plugin.pluginId, {
            settings: Object.keys(result.settings).length > 0 ? result.settings : undefined,
            secretSettings:
                Object.keys(result.secretSettings).length > 0 ? result.secretSettings : undefined,
        });
        saveSpinner.succeed(chalk.green('Work settings saved.'));
    } catch (error) {
        saveSpinner.fail('Failed to save settings');
        throw error;
    }
}
