import { Text } from "@earendil-works/pi-tui";

const SPINNER_INTERVAL = 100;
const SPINNER_FRAMES = ["⠈", "⠐", "⠠", "⢀", "⡀", "⠄", "⠂", "⠁"];

export type SpinnerDetails = {
	spinnerFrame?: number;
	spinnerLabel?: string;
};

type SpinnerUpdate = {
	content: Array<{ type: "text"; text: string }>;
	details: SpinnerDetails;
};

type OnUpdate = ((update: SpinnerUpdate) => void) | undefined;

export function startSpinner(onUpdate: OnUpdate, label: string | (() => string)): () => void {
	let spinnerFrame = 0;
	const tick = () => {
		const currentLabel = typeof label === "function" ? label() : label;
		onUpdate?.({
			content: [{ type: "text", text: `${currentLabel} [${spinnerFrame}]` }],
			details: { spinnerFrame: spinnerFrame++, spinnerLabel: currentLabel },
		});
	};
	tick();
	const interval = setInterval(tick, SPINNER_INTERVAL);
	return () => clearInterval(interval);
}

export function renderSpinner(frame: number, label: string, theme: any): Text {
	const spinner = SPINNER_FRAMES[frame % SPINNER_FRAMES.length];
	return new Text(`${theme.fg("dim", spinner)} ${theme.fg("warning", label)}`, 0, 0);
}
