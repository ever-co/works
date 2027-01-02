const ACTION_KEYS = {
    Open: 'open',
    Answer: 'answer',
    'Show command': 'showCommand',
    'Change limits': 'changeLimits',
    'Clear limit now': 'clearLimit',
    'Clear limits now': 'clearLimits',
    Start: 'start',
    'Cancel workflow run…': 'cancelRun',
    'Power on…': 'powerOn',
    'Power off…': 'powerOff',
    'Destroy…': 'destroy',
    'Remove…': 'remove',
} as const;

type NeedsALookActionKey = (typeof ACTION_KEYS)[keyof typeof ACTION_KEYS];

/** The API names the button in English. A label this app does not know is null and shown as it was sent. */
export function needsALookActionKey(label: string): NeedsALookActionKey | null {
    if (!Object.hasOwn(ACTION_KEYS, label)) return null;
    return ACTION_KEYS[label as keyof typeof ACTION_KEYS];
}
