import { useCallback, useEffect, useState } from 'react';
import type { DesktopLoginStartView, DesktopNodeBridge } from '../shared/ipc-contract';

const READ_FAILED = 'It could not be read whether this app starts when you sign in.';
const SAVE_FAILED = 'This could not be changed. Try again.';

/** Start with the computer: the same switch as in the tray menu. */
export function LoginStartToggle({ bridge }: { bridge: DesktopNodeBridge }) {
	const [loginStart, setLoginStart] = useState<DesktopLoginStartView | undefined>();
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | undefined>();

	const show = useCallback((next: DesktopLoginStartView) => {
		setLoginStart(next);
		setError(undefined);
	}, []);

	const load = useCallback(() => {
		void bridge.getLoginStart().then(show, () => setError(READ_FAILED));
	}, [bridge, show]);

	useEffect(() => {
		load();
		return bridge.onLoginStart(show);
	}, [bridge, load, show]);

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
			{error && !loginStart && (
				<div className="actions">
					<button className="secondary" onClick={load}>
						Try again
					</button>
				</div>
			)}
		</div>
	);
}
