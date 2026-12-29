/**
 * A value inside a sentence of a notification. Amounts and shares are stored raw, so the
 * reader's language decides how they are written.
 */
export type NotificationTextValue =
	| string
	| { readonly cents: number; readonly currency: string }
	| { readonly percent: number }
	| { readonly number: number }
	/** A calendar day, `2026-11-05`. */
	| { readonly date: string }
	/** A few words of the platform's own, named by their key. */
	| { readonly phrase: string };

/**
 * `metadata.text` of a notification: which sentences its title, its message and the label of its
 * link are. A part without a key is shown the way it is stored, in English.
 */
export interface NotificationText {
	readonly title?: string;
	readonly message?: string;
	readonly action?: string;
	readonly values?: Readonly<Record<string, NotificationTextValue>>;
}

/** Null for a notification that names no sentences, such as one stored before they existed. */
export function readNotificationText(metadata: unknown): NotificationText | null {
	const text = (metadata as { text?: unknown } | null | undefined)?.text;
	const isObject = typeof text === 'object' && text !== null && !Array.isArray(text);
	if (!isObject) {
		return null;
	}
	return text as NotificationText;
}
