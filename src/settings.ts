import { App, Notice, PluginSettingTab, Setting, SettingDefinitionItem, TextComponent } from 'obsidian';
import type DailyNoteTasksPlugin from './main';
import { RecurringTasksModal } from './recurring-modal';
import { generateRandomNtfyTopic } from './notification-service';

interface SettingTabInternal {
	settingItems?: unknown[];
}

export class DailyNoteTasksSettingTab extends PluginSettingTab {
	plugin: DailyNoteTasksPlugin;

	constructor(app: App, plugin: DailyNoteTasksPlugin) {
		super(app, plugin);
		this.plugin = plugin;
		(this as unknown as SettingTabInternal).settingItems = [];
	}

	renderTab(): void {
		(this as unknown as SettingTabInternal).settingItems = [];
		this.renderSettings();
	}

	display(): void {
		this.renderSettings();
	}

	private renderSettings(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl).setName('Sections & templates').setHeading();

		// Default Section Header (Daily Notes)
		const headerNames = this.plugin.templateParser.getHeaderNames();

		new Setting(containerEl)
			.setName('Default daily note section header')
			.setDesc('Tasks without a specified @section will be added under this header in daily notes.')
			.addDropdown((dropdown) => {
				for (const header of headerNames) {
					dropdown.addOption(header, header);
				}
				if (!headerNames.includes(this.plugin.settings.defaultHeader)) {
					dropdown.addOption(
						this.plugin.settings.defaultHeader,
						this.plugin.settings.defaultHeader
					);
				}
				dropdown
					.setValue(this.plugin.settings.defaultHeader)
					.onChange(async (value) => {
						this.plugin.settings.defaultHeader = value;
						await this.plugin.saveSettings();
					});
			})
			.addText((text) => {
				text
					.setPlaceholder('Or type custom header...')
					.setValue(this.plugin.settings.defaultHeader)
					.onChange(async (value) => {
						if (value.trim()) {
							this.plugin.settings.defaultHeader = value.trim();
							await this.plugin.saveSettings();
						}
					});
			});

		// Default Section Header (Custom Notes e.g. /groceries)
		new Setting(containerEl)
			.setName('Default custom note header')
			.setDesc('Header used when targeting a custom note (/note) without a specified @section (e.g. "todos" creates "## todos").')
			.addText((text) => {
				text
					.setPlaceholder('Todos')
					.setValue(this.plugin.settings.defaultCustomNoteHeader || 'Todos')
					.onChange(async (value) => {
						this.plugin.settings.defaultCustomNoteHeader = value.trim() || 'Todos';
						await this.plugin.saveSettings();
					});
			});

		// Heading level for new sections
		new Setting(containerEl)
			.setName('New section heading level')
			.setDesc('Heading level (h1 to h6) used when creating a new section in a note.')
			.addDropdown((dropdown) => {
				dropdown
					.addOption('1', 'H1 (#)')
					.addOption('2', 'H2 (##)')
					.addOption('3', 'H3 (###)')
					.addOption('4', 'H4 (####)')
					.addOption('5', 'H5 (#####)')
					.addOption('6', 'H6 (######)')
					.setValue(String(this.plugin.settings.newHeaderLevel ?? 2))
					.onChange(async (value) => {
						this.plugin.settings.newHeaderLevel = parseInt(value, 10);
						await this.plugin.saveSettings();
					});
			});

		// Code block under new sections
		new Setting(containerEl)
			.setName('Add "+ add task" button under new sections')
			.setDesc('Automatically insert an inline "+ add task" code block button beneath newly created section headers.')
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.addCodeBlockUnderNewHeaders === true)
					.onChange(async (value) => {
						this.plugin.settings.addCodeBlockUnderNewHeaders = value;
						await this.plugin.saveSettings();
					});
			});

		// Time Options
		new Setting(containerEl).setName('Time formatting').setHeading();

		new Setting(containerEl)
			.setName('Time format')
			.setDesc('Format used when a natural language time is typed (e.g. "hh:mm" for 17:00 or "h:mm a" for 5:00 pm).')
			.addText((text) =>
				text
					.setPlaceholder('Hh:mm')
					.setValue(this.plugin.settings.timeFormat || 'HH:mm')
					.onChange(async (value) => {
						this.plugin.settings.timeFormat = value.trim() || 'HH:mm';
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName('Time placement')
			.setDesc('Where parsed times should be placed in the task bullet.')
			.addDropdown((dropdown) => {
				dropdown
					.addOption('natural', 'Natural: keep where typed in sentence')
					.addOption('prefix', 'Prefix: - [ ] 17:00 Buy groceries')
					.addOption('suffix', 'Suffix: - [ ] Buy groceries 17:00')
					.setValue(this.plugin.settings.timePosition || 'natural')
					.onChange(async (value) => {
						this.plugin.settings.timePosition = value as 'natural' | 'prefix' | 'suffix';
						await this.plugin.saveSettings();
					});
			});

		// Capture Behavior
		new Setting(containerEl).setName('Capture behavior').setHeading();

		let inNewTabSetting: Setting | null = null;
		let swapToNewTabSetting: Setting | null = null;

		const updateSubSettingsVisibility = () => {
			const isOpenNote = this.plugin.settings.openNoteOnTaskAdd === true;
			const isInNewTab = this.plugin.settings.openNoteInNewTab === true;

			if (inNewTabSetting !== null) {
				inNewTabSetting.settingEl.classList.toggle('dnt-hidden', !isOpenNote);
			}
			if (swapToNewTabSetting !== null) {
				swapToNewTabSetting.settingEl.classList.toggle(
					'dnt-hidden',
					!(isOpenNote && isInNewTab)
				);
			}
		};

		new Setting(containerEl)
			.setName('Open note on task add')
			.setDesc('Automatically open the target note and highlight (select) the newly added task.')
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.openNoteOnTaskAdd === true)
					.onChange(async (value) => {
						this.plugin.settings.openNoteOnTaskAdd = value;
						await this.plugin.saveSettings();
						updateSubSettingsVisibility();
					});
			});

		inNewTabSetting = new Setting(containerEl)
			.setName('In new tab')
			.setDesc('Open the note in a new tab instead of the current active tab.')
			.setClass('dnt-sub-setting')
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.openNoteInNewTab === true)
					.onChange(async (value) => {
						this.plugin.settings.openNoteInNewTab = value;
						await this.plugin.saveSettings();
						updateSubSettingsVisibility();
					});
			});

		swapToNewTabSetting = new Setting(containerEl)
			.setName('Swap to new tab')
			.setDesc('Automatically focus and switch to the newly opened tab.')
			.setClass('dnt-sub-setting-indent')
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.swapToNewTab !== false)
					.onChange(async (value) => {
						this.plugin.settings.swapToNewTab = value;
						await this.plugin.saveSettings();
					});
			});

		updateSubSettingsVisibility();

		new Setting(containerEl)
			.setName('Reopen capture for code block button')
			.setDesc(
				'When adding a task via an inline "+ add task" code block button, automatically reopen the capture pane after adding each task to allow rapid sequential task entry.'
			)
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.reopenCaptureOnCodeBlock !== false)
					.onChange(async (value) => {
						this.plugin.settings.reopenCaptureOnCodeBlock = value;
						await this.plugin.saveSettings();
					});
			});

		// Mobile & Desktop Notifications (ntfy.sh)
		new Setting(containerEl).setName('Mobile & desktop notifications (ntfy)').setHeading();

		const notifSettings: Setting[] = [];
		const updateNotifVisibility = () => {
			const enabled = this.plugin.settings.enableNotifications === true;
			for (const s of notifSettings) {
				s.settingEl.classList.toggle('dnt-hidden', !enabled);
			}
		};

		let topicInput: TextComponent | null = null;

		new Setting(containerEl)
			.setName('Enable push notifications')
			.setDesc('Schedule push notifications to your phone (iOS / Android) or desktop when a task has a designated time.')
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.enableNotifications === true)
					.onChange(async (value) => {
						this.plugin.settings.enableNotifications = value;
						if (value && (!this.plugin.settings.ntfyTopic || !this.plugin.settings.ntfyTopic.trim())) {
							this.plugin.settings.ntfyTopic = generateRandomNtfyTopic();
							if (topicInput) {
								topicInput.setValue(this.plugin.settings.ntfyTopic);
							}
						}
						await this.plugin.saveSettings();
						updateNotifVisibility();
					});
			});

		const topicSetting = new Setting(containerEl)
			.setName('Ntfy topic')
			.setDesc('Your unguessable private topic for the free ntfy mobile app. Each user gets their own unique topic.')
			.setClass('dnt-sub-setting')
			.addText((text) => {
				topicInput = text;
				text
					.setPlaceholder('Dnt-...')
					.setValue(this.plugin.settings.ntfyTopic || '')
					.onChange(async (value) => {
						this.plugin.settings.ntfyTopic = value.trim();
						await this.plugin.saveSettings();
					});
			})
			.addButton((btn) => {
				btn.setButtonText('Copy link').setTooltip('Copy subscription URL to clipboard').onClick(() => {
					const server = (this.plugin.settings.notificationServerUrl || 'https://ntfy.sh').replace(/\/+$/, '');
					const topic = (this.plugin.settings.ntfyTopic || '').trim();
					if (topic) {
						void navigator.clipboard.writeText(`${server}/${topic}`);
						new Notice('Ntfy subscribe link copied to clipboard!');
					} else {
						new Notice('Please generate or enter a topic first.');
					}
				});
			})
			.addButton((btn) => {
				btn.setButtonText('Generate new').setTooltip('Generate a fresh unguessable private topic').onClick(async () => {
					const newTopic = generateRandomNtfyTopic();
					this.plugin.settings.ntfyTopic = newTopic;
					if (topicInput) {
						topicInput.setValue(newTopic);
					}
					await this.plugin.saveSettings();
					new Notice(`Generated new private topic: ${newTopic}`);
				});
			});
		notifSettings.push(topicSetting);

		const leadTimeSetting = new Setting(containerEl)
			.setName('Notification lead time')
			.setDesc('When to trigger the reminder relative to the task designated time.')
			.setClass('dnt-sub-setting')
			.addDropdown((dropdown) => {
				dropdown
					.addOption('0', 'At designated time (0m)')
					.addOption('5', '5 Minutes before')
					.addOption('10', '10 Minutes before')
					.addOption('15', '15 Minutes before')
					.addOption('30', '30 Minutes before')
					.setValue(String(this.plugin.settings.notificationLeadTime || 0))
					.onChange(async (value) => {
						this.plugin.settings.notificationLeadTime = parseInt(value, 10);
						await this.plugin.saveSettings();
					});
			});
		notifSettings.push(leadTimeSetting);

		const prioritySetting = new Setting(containerEl)
			.setName('Notification priority')
			.setDesc('Device alert level: High vibrates and makes sound; Urgent bypasses mute/do-not-disturb on Android.')
			.setClass('dnt-sub-setting')
			.addDropdown((dropdown) => {
				dropdown
					.addOption('default', 'Default')
					.addOption('high', 'High (vibrates & sounds)')
					.addOption('urgent', 'Urgent / max')
					.setValue(this.plugin.settings.notificationPriority || 'high')
					.onChange(async (value: string) => {
						this.plugin.settings.notificationPriority = value as 'default' | 'high' | 'urgent';
						await this.plugin.saveSettings();
					});
			});
		notifSettings.push(prioritySetting);

		const deepLinkSetting = new Setting(containerEl)
			.setName('Include link to Obsidian')
			.setDesc('Add an action button on the notification to open Obsidian directly.')
			.setClass('dnt-sub-setting')
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.includeObsidianDeepLink !== false)
					.onChange(async (value) => {
						this.plugin.settings.includeObsidianDeepLink = value;
						await this.plugin.saveSettings();
					});
			});
		notifSettings.push(deepLinkSetting);

		const serverUrlSetting = new Setting(containerEl)
			.setName('Ntfy server URL')
			.setDesc('Custom ntfy instance URL if you self-host. Defaults to HTTPS://ntfy.sh.')
			.setClass('dnt-sub-setting')
			.addText((text) => {
				text
					.setPlaceholder('https://ntfy.sh')
					.setValue(this.plugin.settings.notificationServerUrl || 'https://ntfy.sh')
					.onChange(async (value) => {
						this.plugin.settings.notificationServerUrl = value.trim() || 'https://ntfy.sh';
						await this.plugin.saveSettings();
					});
			});
		notifSettings.push(serverUrlSetting);

		const testSetting = new Setting(containerEl)
			.setName('Test push notification')
			.setDesc('Sends an immediate test alert to your topic so you can confirm your phone receives it.')
			.setClass('dnt-sub-setting')
			.addButton((button) => {
				button
					.setButtonText('Send test alert')
					.setCta()
					.onClick(async () => {
						button.buttonEl.disabled = true;
						button.setButtonText('Sending...');
						await this.plugin.notificationService.sendTestNotification();
						button.setButtonText('Send test alert');
						button.buttonEl.disabled = false;
					});
			});
		notifSettings.push(testSetting);

		updateNotifVisibility();

		// Recurring Tasks
		new Setting(containerEl).setName('Recurring tasks').setHeading();

		new Setting(containerEl)
			.setName('Italicize recurring tasks')
			.setDesc('Format recurring tasks in italics (cursive), matching vault template style (e.g. - [ ] *task name*).')
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.italicizeRecurringTasks !== false)
					.onChange(async (value) => {
						this.plugin.settings.italicizeRecurringTasks = value;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName('Manage recurring tasks')
			.setDesc(
				`Manage active recurring blueprints (${this.plugin.settings.recurringBlueprints.length} active). Injects tasks when daily notes are created and sweeps future notes upon cancellation.`
			)
			.addButton((button) => {
				button.setButtonText('Open manager').onClick(() => {
					new RecurringTasksModal(
						this.app,
						this.plugin.recurringManager,
						this.plugin.templateParser,
						this.plugin.settings.defaultHeader,
						() => this.plugin.settings.recurringBlueprints
					).open();
				});
			});

		// Recent Sections & Notes
		new Setting(containerEl).setName('Autocomplete & recents').setHeading();

		const recentsCount = this.plugin.settings.recentHeaders.length;
		new Setting(containerEl)
			.setName('Recent sections (@)')
			.setDesc(
				recentsCount > 0
					? `Recently used: ${this.plugin.settings.recentHeaders.join(', ')}`
					: 'No recent sections recorded yet.'
			)
			.addButton((button) => {
				button.setButtonText('Clear recent sections').onClick(async () => {
					this.plugin.settings.recentHeaders = [];
					await this.plugin.saveSettings();
					this.renderSettings();
				});
			});

		const recentNotesCount = (this.plugin.settings.recentNotes || []).length;
		new Setting(containerEl)
			.setName('Recent target notes (/)')
			.setDesc(
				recentNotesCount > 0
					? `Recently used: ${this.plugin.settings.recentNotes.join(', ')}`
					: 'No recent target notes recorded yet.'
			)
			.addButton((button) => {
				button.setButtonText('Clear recent notes').onClick(async () => {
					this.plugin.settings.recentNotes = [];
					await this.plugin.saveSettings();
					this.renderSettings();
				});
			});

		new Setting(containerEl)
			.setName('Reload template headers')
			.setDesc('Re-scans the daily note template file to update available section headers.')
			.addButton((button) => {
				button.setButtonText('Reload headers').onClick(async () => {
					await this.plugin.templateParser.loadHeaders();
					this.renderSettings();
				});
			});
	}

	/**
	 * Declarative settings definitions used by Obsidian v1.13+ settings search indexing.
	 * Exposes all settings titles, descriptions, and controls directly to Obsidian's native search bar.
	 */
	getSettingDefinitions(): SettingDefinitionItem[] {
		const headerNames = this.plugin.templateParser.getHeaderNames();
		const headerOptions: Record<string, string> = {};
		for (const h of headerNames) {
			headerOptions[h] = h;
		}
		if (!headerOptions[this.plugin.settings.defaultHeader]) {
			headerOptions[this.plugin.settings.defaultHeader] = this.plugin.settings.defaultHeader;
		}

		return [
			{
				type: 'group',
				heading: 'Sections & templates',
				items: [
					{
						name: 'Default daily note section header',
						desc: 'Tasks without a specified @section will be added under this header in daily notes.',
						control: {
							type: 'dropdown',
							key: 'defaultHeader',
							options: headerOptions,
						},
					},
					{
						name: 'Default custom note header',
						desc: 'Header used when targeting a custom note (/note) without a specified @section (e.g. "todos" creates "## todos").',
						control: {
							type: 'text',
							key: 'defaultCustomNoteHeader',
							placeholder: 'Todos',
						},
					},
					{
						name: 'New section heading level',
						desc: 'Heading level (h1 to h6) used when creating a new section in a note.',
						control: {
							type: 'dropdown',
							key: 'newHeaderLevel',
							options: {
								'1': 'H1 (#)',
								'2': 'H2 (##)',
								'3': 'H3 (###)',
								'4': 'H4 (####)',
								'5': 'H5 (#####)',
								'6': 'H6 (######)',
							},
						},
					},
					{
						name: 'Add "+ add task" button under new sections',
						desc: 'Automatically insert an inline "+ add task" code block button beneath newly created section headers.',
						control: {
							type: 'toggle',
							key: 'addCodeBlockUnderNewHeaders',
						},
					},
				],
			},
			{
				type: 'group',
				heading: 'Time formatting',
				items: [
					{
						name: 'Time format',
						desc: 'Format used when a natural language time is typed (e.g. "hh:mm" for 17:00 or "h:mm a" for 5:00 pm).',
						control: {
							type: 'text',
							key: 'timeFormat',
							placeholder: 'Hh:mm',
						},
					},
					{
						name: 'Time placement',
						desc: 'Where parsed times should be placed in the task bullet.',
						control: {
							type: 'dropdown',
							key: 'timePosition',
							options: {
								natural: 'Natural: keep where typed in sentence',
								prefix: 'Prefix: - [ ] 17:00 Buy groceries',
								suffix: 'Suffix: - [ ] Buy groceries 17:00',
							},
						},
					},
				],
			},
			{
				type: 'group',
				heading: 'Capture behavior',
				items: [
					{
						name: 'Open note on task add',
						desc: 'Automatically open the target note and highlight (select) the newly added task.',
						control: {
							type: 'toggle',
							key: 'openNoteOnTaskAdd',
						},
					},
					{
						name: 'In new tab',
						desc: 'Open the note in a new tab instead of the current active tab.',
						visible: () => this.plugin.settings.openNoteOnTaskAdd,
						control: {
							type: 'toggle',
							key: 'openNoteInNewTab',
						},
					},
					{
						name: 'Swap to new tab',
						desc: 'Automatically focus and switch to the newly opened tab.',
						visible: () =>
							this.plugin.settings.openNoteOnTaskAdd &&
							this.plugin.settings.openNoteInNewTab,
						control: {
							type: 'toggle',
							key: 'swapToNewTab',
						},
					},
					{
						name: 'Reopen capture for code block button',
						desc: 'When adding a task via an inline "+ add task" code block button, automatically reopen the capture pane after adding each task to allow rapid sequential task entry.',
						control: {
							type: 'toggle',
							key: 'reopenCaptureOnCodeBlock',
						},
					},
				],
			},
			{
				type: 'group',
				heading: 'Recurring tasks',
				items: [
					{
						name: 'Italicize recurring tasks',
						desc: 'Format recurring tasks in italics (cursive), matching vault template style (e.g. - [ ] *task name*).',
						control: {
							type: 'toggle',
							key: 'italicizeRecurringTasks',
						},
					},
				],
			},
			{
				type: 'group',
				heading: 'Mobile & desktop notifications',
				items: [
					{
						name: 'Enable push notifications',
						desc: 'Schedule push notifications to your phone (iOS / Android) or desktop when a task has a designated time.',
						control: {
							type: 'toggle',
							key: 'enableNotifications',
						},
					},
					{
						name: 'Ntfy topic',
						desc: 'Your private topic name in the free ntfy mobile app (e.g. "my-daily-tasks-a7x9").',
						visible: () => this.plugin.settings.enableNotifications,
						control: {
							type: 'text',
							key: 'ntfyTopic',
							placeholder: 'my-obsidian-tasks-xyz',
						},
					},
					{
						name: 'Notification lead time',
						desc: 'When to trigger the reminder relative to the task designated time.',
						visible: () => this.plugin.settings.enableNotifications,
						control: {
							type: 'dropdown',
							key: 'notificationLeadTime',
							options: {
								'0': 'At designated time (0m)',
								'5': '5 Minutes before',
								'10': '10 Minutes before',
								'15': '15 Minutes before',
								'30': '30 Minutes before',
							},
						},
					},
					{
						name: 'Notification priority',
						desc: 'Device alert level (Default, High, Urgent).',
						visible: () => this.plugin.settings.enableNotifications,
						control: {
							type: 'dropdown',
							key: 'notificationPriority',
							options: {
								default: 'Default',
								high: 'High (vibrates & sounds)',
								urgent: 'Urgent / max',
							},
						},
					},
					{
						name: 'Ntfy server URL',
						desc: 'Custom ntfy instance URL if you self-host. Defaults to HTTPS://ntfy.sh.',
						visible: () => this.plugin.settings.enableNotifications,
						control: {
							type: 'text',
							key: 'notificationServerUrl',
							placeholder: 'https://ntfy.sh',
						},
					},
				],
			},
		];
	}
}
