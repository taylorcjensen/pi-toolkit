import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { renderSpinner, startSpinner, type SpinnerDetails } from "../lib/spinner.js";
import { invokeAppleMaps } from "./helper.js";
import {
	MAX_MODEL_JSON_BYTES,
	boundModelData,
	sanitizeText,
	withDefaults,
	type AppleMapsParams,
	type HelperError,
} from "./protocol.js";

const appleMapsParameters = Type.Object({
	action: StringEnum(["search", "lookup", "reverse_geocode", "directions", "eta"] as const, {
		description: "Apple Maps operation to perform",
	}),
	query: Type.Optional(Type.String({ description: "Search text (search only)" })),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 10, description: "Maximum search results (default 5)" })),
	centerLatitude: Type.Optional(Type.Number({ description: "Search-region center latitude; requires centerLongitude and spanMeters" })),
	centerLongitude: Type.Optional(Type.Number({ description: "Search-region center longitude; requires centerLatitude and spanMeters" })),
	spanMeters: Type.Optional(Type.Number({ exclusiveMinimum: 0, description: "Search-region width/height in meters" })),
	regionMode: Type.Optional(StringEnum(["bias", "required"] as const, { description: "Search region behavior (default bias)" })),
	placeId: Type.Optional(Type.String({ description: "MapKit place identifier (lookup only)" })),
	latitude: Type.Optional(Type.Number({ description: "Latitude (reverse_geocode only)" })),
	longitude: Type.Optional(Type.Number({ description: "Longitude (reverse_geocode only)" })),
	sourcePlaceId: Type.Optional(Type.String({ description: "Route source MapKit place identifier" })),
	sourceLatitude: Type.Optional(Type.Number({ description: "Route source latitude; requires sourceLongitude" })),
	sourceLongitude: Type.Optional(Type.Number({ description: "Route source longitude; requires sourceLatitude" })),
	destinationPlaceId: Type.Optional(Type.String({ description: "Route destination MapKit place identifier" })),
	destinationLatitude: Type.Optional(Type.Number({ description: "Route destination latitude; requires destinationLongitude" })),
	destinationLongitude: Type.Optional(Type.Number({ description: "Route destination longitude; requires destinationLatitude" })),
	transport: Type.Optional(StringEnum(["driving", "walking", "cycling", "transit"] as const, {
		description: "Transport mode (default driving; transit is ETA-only)",
	})),
	departureDate: Type.Optional(Type.String({ description: "RFC3339 departure date-time; mutually exclusive with arrivalDate" })),
	arrivalDate: Type.Optional(Type.String({ description: "RFC3339 arrival date-time; mutually exclusive with departureDate" })),
	alternatives: Type.Optional(Type.Boolean({ description: "Request alternate routes (directions only)" })),
	avoidTolls: Type.Optional(Type.Boolean({ description: "Prefer routes without tolls (directions only)" })),
	avoidHighways: Type.Optional(Type.Boolean({ description: "Prefer routes without highways (directions only)" })),
}, { additionalProperties: false });

interface AppleMapsDetails extends SpinnerDetails {
	action?: string;
	data?: Record<string, unknown>;
	error?: HelperError;
	outputTruncated?: boolean;
}

function actionSubject(args: Partial<AppleMapsParams>): string {
	switch (args.action) {
		case "search": return sanitizeText(args.query ?? "");
		case "lookup": return sanitizeText(args.placeId ?? "");
		case "reverse_geocode": return `${args.latitude ?? "?"}, ${args.longitude ?? "?"}`;
		case "directions":
		case "eta": {
			const source = args.sourcePlaceId ?? `${args.sourceLatitude ?? "?"},${args.sourceLongitude ?? "?"}`;
			const destination = args.destinationPlaceId ?? `${args.destinationLatitude ?? "?"},${args.destinationLongitude ?? "?"}`;
			return `${sanitizeText(String(source), 120)} → ${sanitizeText(String(destination), 120)}`;
		}
		default: return "";
	}
}

function placeName(value: unknown): string {
	if (!value || typeof value !== "object") return "Unnamed place";
	const place = value as Record<string, unknown>;
	return sanitizeText(String(place.name ?? place.formattedAddress ?? "Unnamed place"), 160);
}

function shortPlaceAddress(value: unknown): string {
	if (!value || typeof value !== "object") return "Address unavailable";
	const place = value as Record<string, unknown>;
	const address = place.shortAddress ?? place.formattedAddress;
	return address ? sanitizeText(String(address), 240) : "Address unavailable";
}

function placeLine(value: unknown): string {
	if (!value || typeof value !== "object") return "Unnamed place";
	const place = value as Record<string, unknown>;
	const name = placeName(place);
	const address = shortPlaceAddress(place);
	return address !== "Address unavailable" && address !== name ? `${name} — ${address}` : name;
}

function numberedPlace(value: unknown, index: number, theme: any): string {
	const marker = theme.fg("accent", `${index + 1}.`);
	const name = `${marker} ${placeName(value)}`;
	const address = shortPlaceAddress(value);
	return address === "Address unavailable" ? name : `${name}  ${theme.fg("dim", address)}`;
}

function numberLabel(value: unknown, suffix: string): string {
	return typeof value === "number" && Number.isFinite(value) ? `${Math.round(value).toLocaleString("en-US")} ${suffix}` : `? ${suffix}`;
}

function compactResult(data: Record<string, unknown>, action: string, theme: any): string {
	if (action === "search" || action === "reverse_geocode") {
		const places = Array.isArray(data.places) ? data.places : [];
		if (places.length === 0) return theme.fg("muted", "No places found");
		return places.map((place, index) => numberedPlace(place, index, theme)).join("\n");
	}
	if (action === "lookup") return theme.fg("accent", placeLine(data.place));
	if (action === "directions") {
		const routes = Array.isArray(data.routes) ? data.routes as Array<Record<string, unknown>> : [];
		if (routes.length === 0) return theme.fg("muted", "No routes found");
		return routes.map((route, index) =>
			`${theme.fg("accent", `Route ${index + 1}`)}  ${numberLabel(route.distanceMeters, "m")}  ${numberLabel(route.expectedTravelTimeSeconds, "s")}`,
		).join("\n");
	}
	if (action === "eta") {
		return `${theme.fg("accent", `${placeName(data.source)} → ${placeName(data.destination)}`)}  ${numberLabel(data.distanceMeters, "m")}  ${numberLabel(data.expectedTravelTimeSeconds, "s")}`;
	}
	return theme.fg("muted", "Apple Maps completed");
}

function expandedResult(data: Record<string, unknown>, action: string, theme: any): string {
	const lines = [compactResult(data, action, theme)];
	if (action === "directions") {
		lines.unshift(`${placeLine(data.source)}\n${theme.fg("dim", "to")} ${placeLine(data.destination)}`);
		const routes = Array.isArray(data.routes) ? data.routes as Array<Record<string, unknown>> : [];
		for (const [index, route] of routes.entries()) {
			const advisories = Array.isArray(route.advisories) ? route.advisories.map(String).map(value => sanitizeText(value, 240)) : [];
			if (advisories.length > 0) lines.push(`${theme.fg("warning", `Route ${index + 1} advisories:`)} ${advisories.join("; ")}`);
			const steps = Array.isArray(route.steps) ? route.steps as Array<Record<string, unknown>> : [];
			for (const step of steps) lines.push(`${theme.fg("dim", "▸")} ${sanitizeText(String(step.instructions ?? ""), 240)}  ${numberLabel(step.distanceMeters, "m")}`);
			if (route.stepsTruncated) lines.push(theme.fg("warning", "Route steps truncated"));
		}
	}
	if (action === "eta") {
		if (data.expectedDepartureDate) lines.push(`${theme.fg("dim", "Departure:")} ${sanitizeText(String(data.expectedDepartureDate))}`);
		if (data.expectedArrivalDate) lines.push(`${theme.fg("dim", "Arrival:")} ${sanitizeText(String(data.expectedArrivalDate))}`);
	}
	if (data.outputTruncated) lines.push(theme.fg("warning", "Output truncated to preserve valid JSON"));
	return lines.filter(Boolean).join("\n");
}

export default function appleMapsExtension(pi: ExtensionAPI) {
	pi.registerTool<typeof appleMapsParameters, AppleMapsDetails>({
		name: "apple_maps",
		label: "Maps Search",
		description:
			"Search and look up places, reverse geocode coordinates, get directions, or calculate ETA using native Apple MapKit. " +
			"Route endpoints must be MapKit place IDs or explicit coordinates; search first for free-text endpoints. " +
			"Requests go to Apple. Results and session history may contain sensitive location data. Read-only: no personal Maps library, current location, UI automation, notebook writes, or paid API.",
		promptGuidelines: [
			"Search for a place before routing when only a free-text endpoint is known; never silently resolve route text.",
			"Distances are meters, durations are seconds, and returned dates are UTC RFC3339.",
			"Apple Maps requests and retained session output can reveal sensitive location data.",
			"Do not persist Apple Maps response fields to the notebook; only MapKit place identifiers, links derived from those identifiers, and user-authored place facts belong there.",
		],
		parameters: appleMapsParameters,

		async execute(_id, rawParams, signal, onUpdate) {
			const params = withDefaults(rawParams as AppleMapsParams);
			const stopSpinner = startSpinner(onUpdate, `Asking Apple Maps for ${params.action}…`);
			try {
				const envelope = await invokeAppleMaps(params, signal);
				if (envelope.ok === false) {
					throw new Error(`Apple Maps ${envelope.error.code}: ${sanitizeText(envelope.error.message)}`);
				}
				const data = boundModelData(envelope.data, MAX_MODEL_JSON_BYTES - 512);
				return {
					content: [{ type: "text", text: JSON.stringify(data) }],
					details: {
						action: params.action,
						data,
						outputTruncated: data.outputTruncated === true,
					},
				};
			} finally {
				stopSpinner();
			}
		},

		renderCall(args, theme) {
			const action = sanitizeText(String(args.action ?? "request"), 40);
			const subject = actionSubject(args as Partial<AppleMapsParams>);
			return new Text(
				`${theme.fg("toolTitle", theme.bold("maps"))} ${theme.fg("accent", action)}${subject ? ` ${theme.fg("muted", subject)}` : ""}`,
				0,
				0,
			);
		},

		renderResult(result, { isPartial, expanded }, theme, context) {
			if (isPartial) {
				return renderSpinner(result.details?.spinnerFrame ?? 0, result.details?.spinnerLabel ?? "Asking Apple Maps…", theme);
			}
			if (context.isError) {
				const message = result.content
					.filter(part => part.type === "text")
					.map(part => sanitizeText(part.text, 2_000))
					.join(" ") || "Apple Maps request failed";
				return new Text(theme.fg("error", `✗ ${message}`), 0, 0);
			}
			const details = result.details as AppleMapsDetails | undefined;
			if (details?.error) {
				return new Text(theme.fg("error", `✗ ${sanitizeText(details.error.code)}: ${sanitizeText(details.error.message)}`), 0, 0);
			}
			if (!details?.data || !details.action) return new Text(theme.fg("muted", "No Apple Maps results"), 0, 0);
			const text = expanded
				? expandedResult(details.data, details.action, theme)
				: compactResult(details.data, details.action, theme);
			return new Text(text, 0, 0);
		},
	});
}
