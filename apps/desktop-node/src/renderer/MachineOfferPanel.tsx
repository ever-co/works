import { useCallback, useEffect, useState } from 'react';
import {
	MAX_CONCURRENCY,
	MAX_CPU_CEILING,
	MIN_CONCURRENCY,
	MIN_CPU_CEILING,
	MIN_MEMORY_CEILING_MB,
	type DesktopMachineOfferOutcome,
	type DesktopMachineOfferView,
	type DesktopNodeBridge
} from '../shared/ipc-contract';
import {
	describeSavedOffer,
	hasMachineOfferChange,
	machineOfferChange,
	machineOfferProblems,
	toMachineOfferDraft,
	toggleOfferedTag,
	type MachineOfferDraft
} from './machine-offer-draft';

const SAVE_FAILED = 'The change could not be saved, so nothing changed. Try again.';

interface MachineOfferPanelProps {
	bridge: DesktopNodeBridge;
	onSaved(): void;
}

/** Jobs at once, CPU and memory limits and the capabilities, changed without enrolling again. */
export function MachineOfferPanel({ bridge, onSaved }: MachineOfferPanelProps) {
	const [offer, setOffer] = useState<DesktopMachineOfferView | undefined>();
	const [draft, setDraft] = useState<MachineOfferDraft | undefined>();
	const [loadFailed, setLoadFailed] = useState(false);
	const [saving, setSaving] = useState(false);
	const [outcome, setOutcome] = useState<DesktopMachineOfferOutcome | undefined>();

	const show = useCallback((next: DesktopMachineOfferView) => {
		setOffer(next);
		setDraft(toMachineOfferDraft(next));
	}, []);

	const load = useCallback(() => {
		setLoadFailed(false);
		void bridge.getMachineOffer().then(show, () => setLoadFailed(true));
	}, [bridge, show]);

	useEffect(load, [load]);

	const edit = (next: MachineOfferDraft) => {
		setDraft(next);
		setOutcome(undefined);
	};

	const save = async (stored: DesktopMachineOfferView, edited: MachineOfferDraft) => {
		setSaving(true);
		try {
			const result = await bridge.setMachineOffer(machineOfferChange(stored, edited));
			setOutcome(result);
			if (result.offer) {
				show(result.offer);
				onSaved();
			}
		} catch {
			setOutcome({ ok: false, error: SAVE_FAILED });
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className="panel" data-testid="machine-offer">
			<h2>What this computer offers</h2>
			<p className="muted">
				How much work runs here at once, and which work. This computer keeps its entry in Fleet. A lower limit
				set for it there still counts.
			</p>
			{loadFailed && (
				<>
					<div className="error-note">What this computer offers could not be read.</div>
					<div className="actions">
						<button className="secondary" onClick={load}>
							Try again
						</button>
					</div>
				</>
			)}
			{!offer && !loadFailed && <p className="muted">Looking at what this computer has…</p>}
			{offer && draft && (
				<MachineOfferForm
					offer={offer}
					draft={draft}
					saving={saving}
					onEdit={edit}
					onSave={() => void save(offer, draft)}
				/>
			)}
			{outcome?.ok && <p className="muted">{describeSavedOffer(outcome)}</p>}
			{outcome?.error && <div className="error-note">{outcome.error}</div>}
		</div>
	);
}

interface MachineOfferFormProps {
	offer: DesktopMachineOfferView;
	draft: MachineOfferDraft;
	saving: boolean;
	onEdit(next: MachineOfferDraft): void;
	onSave(): void;
}

function MachineOfferForm({ offer, draft, saving, onEdit, onSave }: MachineOfferFormProps) {
	const problems = machineOfferProblems(draft);
	const changed = hasMachineOfferChange(machineOfferChange(offer, draft));
	const canSave = changed && problems.length === 0 && !saving;
	let saveLabel = 'Save changes';
	if (saving) {
		saveLabel = 'Saving…';
	}

	return (
		<>
			<label className="field">
				<span>Jobs at once</span>
				<input
					type="number"
					min={MIN_CONCURRENCY}
					max={MAX_CONCURRENCY}
					value={draft.jobs}
					disabled={saving}
					onChange={(event) => onEdit({ ...draft, jobs: event.target.value })}
				/>
			</label>
			<label className="field">
				<span>
					<input
						type="checkbox"
						checked={draft.cpuLimited}
						disabled={saving}
						onChange={(event) => onEdit({ ...draft, cpuLimited: event.target.checked })}
					/>{' '}
					Take no new work above this CPU use (percent)
				</span>
			</label>
			{draft.cpuLimited && (
				<input
					type="number"
					aria-label="CPU limit in percent"
					min={MIN_CPU_CEILING}
					max={MAX_CPU_CEILING}
					value={draft.cpu}
					disabled={saving}
					onChange={(event) => onEdit({ ...draft, cpu: event.target.value })}
				/>
			)}
			<label className="field">
				<span>
					<input
						type="checkbox"
						checked={draft.memoryLimited}
						disabled={saving}
						onChange={(event) => onEdit({ ...draft, memoryLimited: event.target.checked })}
					/>{' '}
					Take no new work above this memory use (MB)
				</span>
			</label>
			{draft.memoryLimited && (
				<input
					type="number"
					aria-label="Memory limit in MB"
					min={MIN_MEMORY_CEILING_MB}
					step={256}
					value={draft.memory}
					disabled={saving}
					onChange={(event) => onEdit({ ...draft, memory: event.target.value })}
				/>
			)}

			<fieldset className="field">
				<legend>Capabilities</legend>
				<p className="muted">Work that needs a capability you uncheck is not sent to this computer.</p>
				{offer.capabilities.length === 0 && (
					<p className="muted">Nothing optional was found on this computer.</p>
				)}
				{offer.capabilities.map((capability) => (
					<label className="field" key={capability.tag}>
						<span>
							<input
								type="checkbox"
								checked={draft.offered.includes(capability.tag)}
								disabled={saving}
								onChange={() => onEdit(toggleOfferedTag(draft, capability.tag))}
							/>{' '}
							{capability.tag}
							{!capability.found && <span className="muted"> (not found right now)</span>}
						</span>
					</label>
				))}
				<p className="muted">Always reported:</p>
				<div className="tags">
					{offer.alwaysReported.map((tag) => (
						<span className="badge" key={tag}>
							{tag}
						</span>
					))}
				</div>
			</fieldset>

			{changed &&
				problems.map((problem) => (
					<div className="error-note" key={problem}>
						{problem}
					</div>
				))}
			<div className="actions">
				<button disabled={!canSave} onClick={onSave}>
					{saveLabel}
				</button>
				<button
					className="secondary"
					disabled={!changed || saving}
					onClick={() => onEdit(toMachineOfferDraft(offer))}
				>
					Discard changes
				</button>
			</div>
		</>
	);
}
