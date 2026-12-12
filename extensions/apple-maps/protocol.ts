export const APPLE_MAPS_PROTOCOL_VERSION = 1;
export const MAX_EXTERNAL_STRING_LENGTH = 1_000;
export const MAX_MODEL_JSON_BYTES = 48 * 1024;

export const ACTIONS = ["search", "lookup", "reverse_geocode", "directions", "eta"] as const;
export type AppleMapsAction = (typeof ACTIONS)[number];
export type Transport = "driving" | "walking" | "cycling" | "transit";
export type RegionMode = "bias" | "required";

export interface AppleMapsParams {
	action: AppleMapsAction;
	query?: string;
	limit?: number;
	centerLatitude?: number;
	centerLongitude?: number;
	spanMeters?: number;
	regionMode?: RegionMode;
	placeId?: string;
	latitude?: number;
	longitude?: number;
	sourcePlaceId?: string;
	sourceLatitude?: number;
	sourceLongitude?: number;
	destinationPlaceId?: string;
	destinationLatitude?: number;
	destinationLongitude?: number;
	transport?: Transport;
	departureDate?: string;
	arrivalDate?: string;
	alternatives?: boolean;
	avoidTolls?: boolean;
	avoidHighways?: boolean;
}

export interface HelperError {
	code: string;
	message: string;
	domain?: string;
}

export type HelperEnvelope =
	| { protocolVersion: 1; ok: true; action: string; data: Record<string, unknown> }
	| { protocolVersion: 1; ok: false; action?: string; error: HelperError };

const RFC3339_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/g;

function requireNonEmptyString(value: unknown, field: string): asserts value is string {
	if (typeof value !== "string" || value.trim().length === 0) {
		throw new Error(`${field} must be a non-empty string`);
	}
	if (value.length > MAX_EXTERNAL_STRING_LENGTH) {
		throw new Error(`${field} must be at most ${MAX_EXTERNAL_STRING_LENGTH} characters`);
	}
}

function requireCoordinate(latitude: unknown, longitude: unknown, prefix = "coordinate"): void {
	if (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
		throw new Error(`${prefix} latitude must be a finite number from -90 to 90`);
	}
	if (typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
		throw new Error(`${prefix} longitude must be a finite number from -180 to 180`);
	}
}

function validateRouteEndpoint(params: AppleMapsParams, prefix: "source" | "destination"): void {
	const placeId = params[`${prefix}PlaceId`];
	const latitude = params[`${prefix}Latitude`];
	const longitude = params[`${prefix}Longitude`];
	const hasPlaceId = placeId !== undefined;
	const hasLatitude = latitude !== undefined;
	const hasLongitude = longitude !== undefined;

	if (hasPlaceId === (hasLatitude || hasLongitude)) {
		throw new Error(`${prefix} must be exactly one of ${prefix}PlaceId or ${prefix}Latitude+${prefix}Longitude`);
	}
	if (hasPlaceId) {
		requireNonEmptyString(placeId, `${prefix}PlaceId`);
		return;
	}
	if (!hasLatitude || !hasLongitude) {
		throw new Error(`${prefix}Latitude and ${prefix}Longitude must be provided together`);
	}
	requireCoordinate(latitude, longitude, prefix);
}

function validateDates(params: AppleMapsParams): void {
	if (params.departureDate !== undefined && params.arrivalDate !== undefined) {
		throw new Error("departureDate and arrivalDate are mutually exclusive");
	}
	for (const field of ["departureDate", "arrivalDate"] as const) {
		const value = params[field];
		if (value !== undefined && (!RFC3339_PATTERN.test(value) || Number.isNaN(Date.parse(value)))) {
			throw new Error(`${field} must be an RFC3339 date-time`);
		}
	}
}

function rejectUnexpectedFields(params: AppleMapsParams, allowedFields: readonly string[]): void {
	const allowed = new Set(["action", ...allowedFields]);
	const unexpected = Object.keys(params).filter(field => !allowed.has(field));
	if (unexpected.length > 0) {
		throw new Error(`${params.action} does not accept: ${unexpected.join(", ")}`);
	}
}

function validateSearch(params: AppleMapsParams): void {
	rejectUnexpectedFields(params, ["query", "limit", "centerLatitude", "centerLongitude", "spanMeters", "regionMode"]);
	requireNonEmptyString(params.query, "query");
	if (params.limit !== undefined && (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 10)) {
		throw new Error("limit must be an integer from 1 to 10");
	}
	const regionValues = [params.centerLatitude, params.centerLongitude, params.spanMeters];
	const provided = regionValues.filter(value => value !== undefined).length;
	if (provided !== 0 && provided !== regionValues.length) {
		throw new Error("centerLatitude, centerLongitude, and spanMeters must be provided together");
	}
	if (provided === regionValues.length) {
		requireCoordinate(params.centerLatitude, params.centerLongitude, "center");
		if (typeof params.spanMeters !== "number" || !Number.isFinite(params.spanMeters) || params.spanMeters <= 0) {
			throw new Error("spanMeters must be a finite number greater than 0");
		}
	}
	if (params.regionMode !== undefined && params.regionMode !== "bias" && params.regionMode !== "required") {
		throw new Error("regionMode must be bias or required");
	}
	if (params.regionMode === "required" && provided !== regionValues.length) {
		throw new Error("regionMode required needs centerLatitude, centerLongitude, and spanMeters");
	}
}

function validateRoute(params: AppleMapsParams): void {
	const sharedFields = [
		"sourcePlaceId", "sourceLatitude", "sourceLongitude",
		"destinationPlaceId", "destinationLatitude", "destinationLongitude",
		"transport", "departureDate", "arrivalDate",
	];
	const directionFields = ["alternatives", "avoidTolls", "avoidHighways"];
	rejectUnexpectedFields(params, params.action === "directions" ? [...sharedFields, ...directionFields] : sharedFields);
	validateRouteEndpoint(params, "source");
	validateRouteEndpoint(params, "destination");
	validateDates(params);
	const allowed = params.action === "eta"
		? ["driving", "walking", "cycling", "transit"]
		: ["driving", "walking", "cycling"];
	if (params.transport !== undefined && !allowed.includes(params.transport)) {
		throw new Error(`transport for ${params.action} must be ${allowed.join(", ")}`);
	}
}

export function validateAppleMapsParams(params: AppleMapsParams): AppleMapsParams {
	if (!params || !ACTIONS.includes(params.action)) {
		throw new Error(`action must be one of ${ACTIONS.join(", ")}`);
	}
	switch (params.action) {
		case "search":
			validateSearch(params);
			break;
		case "lookup":
			rejectUnexpectedFields(params, ["placeId"]);
			requireNonEmptyString(params.placeId, "placeId");
			break;
		case "reverse_geocode":
			rejectUnexpectedFields(params, ["latitude", "longitude"]);
			requireCoordinate(params.latitude, params.longitude);
			break;
		case "directions":
		case "eta":
			validateRoute(params);
			break;
	}
	return params;
}

export function withDefaults(params: AppleMapsParams): AppleMapsParams {
	const validated = validateAppleMapsParams(params);
	if (validated.action === "search") {
		return { ...validated, limit: validated.limit ?? 5, regionMode: validated.regionMode ?? "bias" };
	}
	if (validated.action === "directions" || validated.action === "eta") {
		return { ...validated, transport: validated.transport ?? "driving" };
	}
	return { ...validated };
}

export function sanitizeText(value: string, maximumLength = MAX_EXTERNAL_STRING_LENGTH): string {
	const clean = value.replace(CONTROL_CHARACTERS, "").trim();
	return clean.length <= maximumLength ? clean : `${clean.slice(0, Math.max(0, maximumLength - 1))}…`;
}

export function sanitizeExternalValue(value: unknown): unknown {
	if (typeof value === "string") return sanitizeText(value);
	if (Array.isArray(value)) return value.map(sanitizeExternalValue);
	if (value && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([key, nestedValue]) => [sanitizeText(key), sanitizeExternalValue(nestedValue)]),
		);
	}
	return value;
}

function encodedSize(value: unknown): number {
	return Buffer.byteLength(JSON.stringify(value), "utf8");
}

export function boundModelData(
	data: Record<string, unknown>,
	maximumBytes = MAX_MODEL_JSON_BYTES,
): Record<string, unknown> {
	const bounded = structuredClone(sanitizeExternalValue(data)) as Record<string, unknown>;
	if (encodedSize(bounded) <= maximumBytes) return bounded;
	bounded.outputTruncated = true;

	const routes = Array.isArray(bounded.routes) ? bounded.routes as Array<Record<string, unknown>> : [];
	for (let routeIndex = routes.length - 1; routeIndex >= 0 && encodedSize(bounded) > maximumBytes; routeIndex--) {
		const route = routes[routeIndex];
		const steps = Array.isArray(route.steps) ? route.steps : [];
		while (steps.length > 0 && encodedSize(bounded) > maximumBytes) {
			steps.pop();
			route.stepsTruncated = true;
		}
	}
	for (let routeIndex = routes.length - 1; routeIndex >= 0 && encodedSize(bounded) > maximumBytes; routeIndex--) {
		const advisories = Array.isArray(routes[routeIndex].advisories) ? routes[routeIndex].advisories as unknown[] : [];
		while (advisories.length > 0 && encodedSize(bounded) > maximumBytes) advisories.pop();
	}
	const places = Array.isArray(bounded.places) ? bounded.places : [];
	while (places.length > 1 && encodedSize(bounded) > maximumBytes) {
		places.pop();
		bounded.resultsTruncated = true;
	}
	const placeRecords = [bounded.place, bounded.source, bounded.destination, ...places]
		.filter(value => value && typeof value === "object") as Array<Record<string, unknown>>;
	for (const place of placeRecords) {
		const alternateIdentifiers = Array.isArray(place.alternateIdentifiers) ? place.alternateIdentifiers : [];
		while (alternateIdentifiers.length > 0 && encodedSize(bounded) > maximumBytes) alternateIdentifiers.pop();
	}
	if (encodedSize(bounded) > maximumBytes) {
		throw new Error("Apple Maps response exceeded the safe JSON limit after record-boundary truncation");
	}
	return bounded;
}

export function parseHelperEnvelope(stdout: string, expectedAction?: string): HelperEnvelope {
	let value: unknown;
	try {
		value = JSON.parse(stdout);
	} catch {
		throw new Error("Apple Maps helper returned malformed JSON");
	}
	if (!value || typeof value !== "object") throw new Error("Apple Maps helper returned an invalid envelope");
	const envelope = value as Partial<HelperEnvelope> & Record<string, unknown>;
	if (envelope.protocolVersion !== APPLE_MAPS_PROTOCOL_VERSION || typeof envelope.ok !== "boolean") {
		throw new Error("Apple Maps helper protocol handshake failed");
	}
	if (expectedAction && envelope.action !== expectedAction) {
		throw new Error(`Apple Maps helper returned action ${String(envelope.action)} instead of ${expectedAction}`);
	}
	if (envelope.ok) {
		if (typeof envelope.action !== "string" || !envelope.data || typeof envelope.data !== "object") {
			throw new Error("Apple Maps helper returned an invalid success envelope");
		}
	} else {
		const error = envelope.error as HelperError | undefined;
		if (!error || typeof error.code !== "string" || typeof error.message !== "string") {
			throw new Error("Apple Maps helper returned an invalid error envelope");
		}
	}
	return envelope as HelperEnvelope;
}
