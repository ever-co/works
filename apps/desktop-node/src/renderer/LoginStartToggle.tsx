import { useEffect, useState } from 'react';
import type { DesktopLoginStartView, DesktopNodeBridge } from '../shared/ipc-contract';

const READ_FAILED = 'It could not be read whether this app starts when you sign in. Reopen this window.';
const SAVE_FAILED = 'This could not be changed. Try again.';

/** Start with the computer: the same switch as in the tray menu. */
export function LoginStartToggle({ bridge }: { bridge: DesktopNodeBridge }) {
	const [loginStart, setLoginStart] = useState<DesktopLoginStartView | undefined>();
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | undefined>();

	useEffect(() => {
		void bridge.getLoginStart().then(setLoginStart, () => setError(READ_FAILED));
		return bridge.onLoginStart((next) => {
			setLoginStart(next);
			setError(undefined);
		});
	}, [bridge]);

	const change = async (enabled: boolean) => {
		setSaving(true);
		try {
			const outcome = await bridge.setLoginStart(enabled);
			setLoginStart(outcome.loginStart);
			setError(outcome.error);
		} catch {
			setError(SAVE_FAILED);
		} finally {
			setSaving(false);
		}
	};

	const canChange = loginStart?.supported === true && !saving;

	return (
		<div data-testid="login-start">
			<label className="field">
				<span>
					<input
						type="checkbox"
						checked={loginStart?.enabled === true}
						disabled={!canChange}
						onChange={(event) => void change(event.target.checked)}
					/>{' '}
					Start when I sign in to this computer
				</span>
			</label>
			<p className="muted">The app then starts in the tray without opening this window.</p>
			{loginStart?.note && <p className="muted">{loginStart.note}</p>}
			{error && <div className="error-note">{error}</div>}
		</div>
	);
}
