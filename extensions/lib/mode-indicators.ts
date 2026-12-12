/**
 * Shared mode indicator registry.
 *
 * Uses globalThis so the state is shared across extensions
 * even if jiti creates separate module instances.
 */

export interface ModeIndicator {
	id: string;
	icon: string;
	label?: string;
	color?: string; // theme color name (e.g. "warning", "accent", "success")
}

const KEY = "__pi_mode_indicators__";

function getMap(): Map<string, ModeIndicator> {
	if (!(globalThis as any)[KEY]) {
		(globalThis as any)[KEY] = new Map<string, ModeIndicator>();
	}
	return (globalThis as any)[KEY];
}

export function setModeIndicator(indicator: ModeIndicator): void {
	getMap().set(indicator.id, indicator);
}

export function clearModeIndicator(id: string): void {
	getMap().delete(id);
}

export function getModeIndicators(): ModeIndicator[] {
	return [...getMap().values()];
}

/**
 * Render active mode indicators as a single styled string.
 * Returns "" when no indicators are active — no phantom spaces.
 * Items within the group are separated by 1 space.
 */
export function renderModeIndicators(theme: any): string {
	const modes = getModeIndicators();
	if (modes.length === 0) return "";
	return modes
		.map((m) =>
			theme.fg(
				(m.color || "warning") as any,
				m.icon + (m.label ? ` ${m.label}` : "")
			)
		)
		.join(theme.fg("dim", " "));
}
