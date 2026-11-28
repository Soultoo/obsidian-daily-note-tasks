import { App, Notice, moment, requestUrl } from 'obsidian';
import { Moment, PluginSettings } from './types';

export interface ScheduleReminderOptions {
	header?: string | null;
	noteName?: string | null;
}

export interface ReminderResult {
	success: boolean;
	message?: string;
	scheduledFor?: string;
}

/**
 * Generates an unguessable private random topic for ntfy (e.g. "dnt-k9x2m4p7w1q8").
 */
export function generateRandomNtfyTopic(): string {
	const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
	let result = 'dnt-';
	if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
		const bytes = new Uint8Array(12);
		crypto.getRandomValues(bytes);
		for (let i = 0; i < bytes.length; i++) {
			const byteVal = bytes[i] ?? 0;
			result += chars.charAt(byteVal % chars.length);
		}
	} else {
		for (let i = 0; i < 12; i++) {
			result += chars.charAt(Math.floor(Math.random() * chars.length));
		}
	}
	return result;
}

export class NotificationService {
	private app: App;
	private getSettings: () => PluginSettings;

	constructor(app: App, getSettings: () => PluginSettings) {
		this.app = app;
		this.getSettings = getSettings;
	}

	public isConfigured(): boolean {
		const s = this.getSettings();
		return Boolean(s.enableNotifications && s.ntfyTopic && s.ntfyTopic.trim().length > 0);
	}

	/**
	 * Schedules a push notification for a timed task at its designated time.
	 */
	public async scheduleTaskReminder(
		taskText: string,
		targetMoment: Moment,
		options: ScheduleReminderOptions = {}
	): Promise<ReminderResult> {
		if (!this.isConfigured()) {
			return { success: false, message: 'Notifications are disabled or topic is not set.' };
		}

		const s = this.getSettings();
		const leadTimeMinutes = s.notificationLeadTime || 0;
		const deliveryMoment = targetMoment.clone().subtract(leadTimeMinutes, 'minutes');

		// If delivery time has already passed, don't schedule
		const now = moment();
		if (deliveryMoment.isBefore(now)) {
			return { success: false, message: 'Notification delivery time is in the past.' };
		}

		const serverUrl = (s.notificationServerUrl || 'https://ntfy.sh').replace(/\/+$/, '');
		const topic = s.ntfyTopic.trim();
		const url = `${serverUrl}/${encodeURIComponent(topic)}`;

		// Format title
		const timeDisplay = targetMoment.format('HH:mm');
		let title = `Task Reminder (${timeDisplay})`;
		if (options.header) {
			title = `@${options.header} (${timeDisplay})`;
		}

		// Unix timestamp in seconds for exact scheduling
		const unixSeconds = Math.floor(deliveryMoment.valueOf() / 1000);

		const headers: Record<string, string> = {
			Title: title,
			Priority: s.notificationPriority || 'high',
			Tags: 'alarm_clock,spiral_calendar_pad',
			At: String(unixSeconds),
		};

		// Optional Obsidian deep-link action button
		if (s.includeObsidianDeepLink !== false) {
			const vaultName = this.app.vault.getName();
			let link = `obsidian://open?vault=${encodeURIComponent(vaultName)}`;
			if (options.noteName) {
				link += `&file=${encodeURIComponent(options.noteName)}`;
			}
			headers.Actions = `view, Open in Obsidian, ${link}`;
		}

		try {
			const response = await requestUrl({
				url,
				method: 'POST',
				body: taskText,
				headers,
			});

			if (response.status >= 200 && response.status < 300) {
				const leadInfo = leadTimeMinutes > 0 ? ` (${leadTimeMinutes}m before)` : '';
				const timeFormatted = deliveryMoment.format('MMM D, HH:mm');
				return {
					success: true,
					scheduledFor: timeFormatted,
					message: `Notification scheduled for ${timeFormatted}${leadInfo}`,
				};
			} else {
				return {
					success: false,
					message: `Notification server returned status ${response.status}`,
				};
			}
		} catch (error) {
			console.error('Failed to schedule ntfy reminder:', error);
			return {
				success: false,
				message: error instanceof Error ? error.message : 'Network error while scheduling notification',
			};
		}
	}

	/**
	 * Sends an immediate test notification to verify the phone and topic connection.
	 */
	public async sendTestNotification(): Promise<{ success: boolean; error?: string }> {
		const s = this.getSettings();
		const serverUrl = (s.notificationServerUrl || 'https://ntfy.sh').replace(/\/+$/, '');
		const topic = s.ntfyTopic ? s.ntfyTopic.trim() : '';

		if (!topic) {
			return { success: false, error: 'Please enter a Topic Name first.' };
		}

		const url = `${serverUrl}/${encodeURIComponent(topic)}`;
		const vaultName = this.app.vault.getName();
		const deepLink = `obsidian://open?vault=${encodeURIComponent(vaultName)}`;

		const headers: Record<string, string> = {
			Title: 'Test Notification 🚀',
			Priority: s.notificationPriority || 'high',
			Tags: 'white_check_mark,tada',
			Actions: `view, Open Obsidian, ${deepLink}`,
		};

		try {
			const response = await requestUrl({
				url,
				method: 'POST',
				body: `Connected successfully to Obsidian vault "${vaultName}"! You will receive task alerts here.`,
				headers,
			});

			if (response.status >= 200 && response.status < 300) {
				new Notice(`Test notification sent to ntfy topic "${topic}"!`);
				return { success: true };
			} else {
				const errorMsg = `Server returned HTTP ${response.status}`;
				new Notice(`Failed to send test notification: ${errorMsg}`);
				return { success: false, error: errorMsg };
			}
		} catch (error) {
			const errorMsg = error instanceof Error ? error.message : 'Network error';
			new Notice(`Failed to send test notification: ${errorMsg}`);
			return { success: false, error: errorMsg };
		}
	}
}
