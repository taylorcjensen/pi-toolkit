export const AUTOMATION_DEFINITION_VERSION = 1 as const;

export const SCHEDULE_KEYS = ["Month", "Day", "Weekday", "Hour", "Minute"] as const;
export type ScheduleKey = typeof SCHEDULE_KEYS[number];
export type CalendarSchedule = Partial<Record<ScheduleKey, number>>;

export type AutomationCondition = {
	command: string;
	timeoutSeconds?: number;
};

export type AutomationDefinition = {
	version: typeof AUTOMATION_DEFINITION_VERSION;
	name: string;
	prompt: string;
	schedule: CalendarSchedule | CalendarSchedule[];
	cwd?: string;
	model?: string;
	skills?: string[];
	condition?: AutomationCondition;
	timeoutSeconds?: number;
	enabled?: boolean;
	once?: boolean;
	notify?: { discord?: boolean };
};

export type ValidatedAutomation = AutomationDefinition & {
	enabled: boolean;
	once: boolean;
	timeoutSeconds: number;
	skills: string[];
	notify: { discord: boolean };
};

export type RunStatus =
	| "success"
	| "error"
	| "timeout"
	| "skipped-condition"
	| "skipped-overlap"
	| "disabled";

export type AutomationRunRecord = {
	runId: string;
	name: string;
	trigger: "scheduled" | "manual";
	startedAt: string;
	finishedAt: string;
	durationMs: number;
	status: RunStatus;
	exitCode: number;
	output: string;
	outputBytes?: number;
	outputTruncated?: boolean;
	conditionOutput?: string;
	error?: string;
};

export type ProcessResult = {
	exitCode: number;
	stdout: string;
	stderr: string;
	timedOut: boolean;
	durationMs: number;
	stdoutBytes?: number;
	stderrBytes?: number;
	stdoutTruncated?: boolean;
	stderrTruncated?: boolean;
};
