import Foundation
import MapKit

private let protocolVersion = 1
private let maximumStringLength = 1_000
private let maximumSearchResults = 10
private let maximumRoutes = 3
private let maximumSteps = 25

private struct Request: Decodable {
    let protocolVersion: Int?
    let action: String
    let query: String?
    let limit: Int?
    let centerLatitude: Double?
    let centerLongitude: Double?
    let spanMeters: Double?
    let regionMode: String?
    let placeId: String?
    let latitude: Double?
    let longitude: Double?
    let sourcePlaceId: String?
    let sourceLatitude: Double?
    let sourceLongitude: Double?
    let destinationPlaceId: String?
    let destinationLatitude: Double?
    let destinationLongitude: Double?
    let transport: String?
    let departureDate: String?
    let arrivalDate: String?
    let alternatives: Bool?
    let avoidTolls: Bool?
    let avoidHighways: Bool?
}

private struct PlaceOutput: Encodable {
    let identifier: String?
    let alternateIdentifiers: [String]
    let name: String?
    let latitude: Double
    let longitude: Double
    let formattedAddress: String?
    let shortAddress: String?
    let city: String?
    let region: String?
    let postalCode: String?
    let country: String?
    let countryCode: String?
    let phoneNumber: String?
    let websiteURL: String?
    let timeZone: String?
    let pointOfInterestCategory: String?
    let generatedMapsURL: String
}

private struct SearchOutput: Encodable { let places: [PlaceOutput] }
private struct LookupOutput: Encodable { let place: PlaceOutput }
private struct ReverseOutput: Encodable { let places: [PlaceOutput] }
private struct HealthOutput: Encodable { let protocolVersion: Int }

private struct RouteStepOutput: Encodable {
    let instructions: String
    let notice: String?
    let distanceMeters: Double
    let transport: String
}

private struct RouteOutput: Encodable {
    let distanceMeters: Double
    let expectedTravelTimeSeconds: Double
    let transport: String
    let advisories: [String]
    let hasTolls: Bool
    let hasHighways: Bool
    let steps: [RouteStepOutput]
    let stepsTruncated: Bool
}

private struct DirectionsOutput: Encodable {
    let source: PlaceOutput
    let destination: PlaceOutput
    let routes: [RouteOutput]
}

private struct ETAOutput: Encodable {
    let source: PlaceOutput
    let destination: PlaceOutput
    let distanceMeters: Double
    let expectedTravelTimeSeconds: Double
    let expectedDepartureDate: String
    let expectedArrivalDate: String
    let transport: String
}

private struct SuccessEnvelope<Data: Encodable>: Encodable {
    let protocolVersion = 1
    let ok = true
    let action: String
    let data: Data
}

private struct ErrorDetail: Encodable {
    let code: String
    let message: String
    let domain: String?
}

private struct ErrorEnvelope: Encodable {
    let protocolVersion = 1
    let ok = false
    let action: String?
    let error: ErrorDetail
}

private struct HelperFailure: Error {
    let code: String
    let message: String
    let domain: String?

    init(_ code: String, _ message: String, domain: String? = nil) {
        self.code = code
        self.message = message
        self.domain = domain
    }
}

private func bounded(_ value: String?) -> String? {
    guard let value else { return nil }
    if value.count <= maximumStringLength { return value }
    return String(value.prefix(maximumStringLength - 1)) + "…"
}

private func required(_ value: String?, field: String) throws -> String {
    guard let value, !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
        throw HelperFailure("invalid_request", "\(field) is required")
    }
    return value
}

private func generatedMapsURL(for item: MKMapItem) -> String {
    if let identifier = item.identifier?.rawValue {
        var components = URLComponents(string: "https://maps.apple.com/place")!
        components.queryItems = [URLQueryItem(name: "place-id", value: identifier)]
        return bounded(components.url!.absoluteString)!
    }
    let coordinate = item.location.coordinate
    var components = URLComponents(string: "https://maps.apple.com/")!
    components.queryItems = [
        URLQueryItem(name: "ll", value: "\(coordinate.latitude),\(coordinate.longitude)"),
        URLQueryItem(name: "q", value: item.name),
    ]
    return bounded(components.url!.absoluteString)!
}

private func placeOutput(_ item: MKMapItem) -> PlaceOutput {
    let coordinate = item.location.coordinate
    let placemark = item.placemark
    let representations = item.addressRepresentations
    let formattedAddress = item.address?.fullAddress
        ?? representations?.fullAddress(includingRegion: true, singleLine: true)
        ?? placemark.title
    let shortAddress = item.address?.shortAddress
        ?? representations?.fullAddress(includingRegion: false, singleLine: true)

    return PlaceOutput(
        identifier: bounded(item.identifier?.rawValue),
        alternateIdentifiers: item.alternateIdentifiers.map(\.rawValue).compactMap(bounded).sorted(),
        name: bounded(item.name),
        latitude: coordinate.latitude,
        longitude: coordinate.longitude,
        formattedAddress: bounded(formattedAddress),
        shortAddress: bounded(shortAddress),
        city: bounded(placemark.locality),
        region: bounded(placemark.administrativeArea),
        postalCode: bounded(placemark.postalCode),
        country: bounded(placemark.country),
        countryCode: bounded(placemark.countryCode),
        phoneNumber: bounded(item.phoneNumber),
        websiteURL: bounded(item.url?.absoluteString),
        timeZone: bounded(item.timeZone?.identifier),
        pointOfInterestCategory: bounded(item.pointOfInterestCategory?.rawValue),
        generatedMapsURL: generatedMapsURL(for: item)
    )
}

private func parseDate(_ value: String?, field: String) throws -> Date? {
    guard let value else { return nil }
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let date = formatter.date(from: value) { return date }
    formatter.formatOptions = [.withInternetDateTime]
    guard let date = formatter.date(from: value) else {
        throw HelperFailure("invalid_request", "\(field) must be RFC3339")
    }
    return date
}

private func formatDate(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.string(from: date)
}

private func mapItem(identifier: String) async throws -> MKMapItem {
    guard let mapIdentifier = MKMapItem.Identifier(rawValue: identifier) else {
        throw HelperFailure("invalid_place_id", "The MapKit place identifier is invalid")
    }
    do {
        return try await MKMapItemRequest(mapItemIdentifier: mapIdentifier).mapItem
    } catch {
        throw mapFailure(error, fallback: "lookup_failed")
    }
}

private func coordinateMapItem(latitude: Double?, longitude: Double?, prefix: String) throws -> MKMapItem {
    guard let latitude, let longitude,
          (-90.0...90.0).contains(latitude), (-180.0...180.0).contains(longitude) else {
        throw HelperFailure("invalid_request", "\(prefix) latitude and longitude are invalid")
    }
    return MKMapItem(location: CLLocation(latitude: latitude, longitude: longitude), address: nil)
}

private func endpointMapItem(_ request: Request, source: Bool) async throws -> MKMapItem {
    let prefix = source ? "source" : "destination"
    let identifier = source ? request.sourcePlaceId : request.destinationPlaceId
    let latitude = source ? request.sourceLatitude : request.destinationLatitude
    let longitude = source ? request.sourceLongitude : request.destinationLongitude
    if let identifier { return try await mapItem(identifier: identifier) }
    return try coordinateMapItem(latitude: latitude, longitude: longitude, prefix: prefix)
}

private func transportType(_ value: String?, eta: Bool) throws -> MKDirectionsTransportType {
    switch value ?? "driving" {
    case "driving": return .automobile
    case "walking": return .walking
    case "cycling": return .cycling
    case "transit" where eta: return .transit
    default: throw HelperFailure("invalid_transport", "Unsupported transport for this action")
    }
}

private func transportName(_ value: MKDirectionsTransportType) -> String {
    if value == .automobile { return "driving" }
    if value == .walking { return "walking" }
    if value == .cycling { return "cycling" }
    if value == .transit { return "transit" }
    return "unknown"
}

private func directionsRequest(_ input: Request, eta: Bool) async throws -> MKDirections.Request {
    let request = MKDirections.Request()
    request.source = try await endpointMapItem(input, source: true)
    request.destination = try await endpointMapItem(input, source: false)
    request.transportType = try transportType(input.transport, eta: eta)
    request.departureDate = try parseDate(input.departureDate, field: "departureDate")
    request.arrivalDate = try parseDate(input.arrivalDate, field: "arrivalDate")
    if !eta {
        request.requestsAlternateRoutes = input.alternatives ?? false
        request.tollPreference = input.avoidTolls == true ? .avoid : .any
        request.highwayPreference = input.avoidHighways == true ? .avoid : .any
    }
    return request
}

private func runSearch(_ input: Request) async throws -> SearchOutput {
    let query = try required(input.query, field: "query")
    let request: MKLocalSearch.Request
    if let latitude = input.centerLatitude, let longitude = input.centerLongitude, let span = input.spanMeters {
        guard span > 0 else { throw HelperFailure("invalid_request", "spanMeters must be greater than 0") }
        let center = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
        let region = MKCoordinateRegion(center: center, latitudinalMeters: span, longitudinalMeters: span)
        request = MKLocalSearch.Request(naturalLanguageQuery: query, region: region)
    } else {
        request = MKLocalSearch.Request(naturalLanguageQuery: query)
    }
    request.regionPriority = input.regionMode == "required" ? .required : .default
    do {
        let response = try await MKLocalSearch(request: request).start()
        let limit = min(max(input.limit ?? 5, 1), maximumSearchResults)
        let places = response.mapItems.prefix(limit).map(placeOutput)
        if places.isEmpty { throw HelperFailure("no_results", "Apple Maps found no matching places") }
        return SearchOutput(places: Array(places))
    } catch let failure as HelperFailure {
        throw failure
    } catch {
        throw mapFailure(error, fallback: "search_failed")
    }
}

private func runLookup(_ input: Request) async throws -> LookupOutput {
    let identifier = try required(input.placeId, field: "placeId")
    return LookupOutput(place: placeOutput(try await mapItem(identifier: identifier)))
}

private func runReverseGeocode(_ input: Request) async throws -> ReverseOutput {
    let coordinateItem = try coordinateMapItem(latitude: input.latitude, longitude: input.longitude, prefix: "coordinate")
    guard let reverseRequest = MKReverseGeocodingRequest(location: coordinateItem.location) else {
        throw HelperFailure("invalid_request", "The coordinate could not be reverse geocoded")
    }
    do {
        let items = try await reverseRequest.mapItems
        if items.isEmpty { throw HelperFailure("no_results", "Apple Maps found no place for this coordinate") }
        return ReverseOutput(places: items.prefix(maximumSearchResults).map(placeOutput))
    } catch let failure as HelperFailure {
        throw failure
    } catch {
        throw mapFailure(error, fallback: "reverse_geocode_failed")
    }
}

private func runDirections(_ input: Request) async throws -> DirectionsOutput {
    let request = try await directionsRequest(input, eta: false)
    do {
        let response = try await MKDirections(request: request).calculate()
        if response.routes.isEmpty { throw HelperFailure("directions_not_found", "Apple Maps found no route") }
        let routes = response.routes.prefix(maximumRoutes).map { route in
            let steps = route.steps.prefix(maximumSteps).map { step in
                RouteStepOutput(
                    instructions: bounded(step.instructions) ?? "",
                    notice: bounded(step.notice),
                    distanceMeters: step.distance,
                    transport: transportName(step.transportType)
                )
            }
            return RouteOutput(
                distanceMeters: route.distance,
                expectedTravelTimeSeconds: route.expectedTravelTime,
                transport: transportName(route.transportType),
                advisories: route.advisoryNotices.compactMap(bounded),
                hasTolls: route.hasTolls,
                hasHighways: route.hasHighways,
                steps: Array(steps),
                stepsTruncated: route.steps.count > maximumSteps
            )
        }
        return DirectionsOutput(
            source: placeOutput(response.source),
            destination: placeOutput(response.destination),
            routes: Array(routes)
        )
    } catch let failure as HelperFailure {
        throw failure
    } catch {
        throw mapFailure(error, fallback: "directions_failed")
    }
}

private func runETA(_ input: Request) async throws -> ETAOutput {
    let request = try await directionsRequest(input, eta: true)
    do {
        let response = try await MKDirections(request: request).calculateETA()
        return ETAOutput(
            source: placeOutput(response.source),
            destination: placeOutput(response.destination),
            distanceMeters: response.distance,
            expectedTravelTimeSeconds: response.expectedTravelTime,
            expectedDepartureDate: formatDate(response.expectedDepartureDate),
            expectedArrivalDate: formatDate(response.expectedArrivalDate),
            transport: transportName(response.transportType)
        )
    } catch {
        throw mapFailure(error, fallback: "eta_failed")
    }
}

private func mapFailure(_ error: Error, fallback: String) -> HelperFailure {
    let nsError = error as NSError
    if nsError.domain == MKErrorDomain {
        switch nsError.code {
        case 2: return HelperFailure("mapkit_server_failure", "Apple Maps service could not complete the request", domain: nsError.domain)
        case 3: return HelperFailure("mapkit_throttled", "Apple Maps temporarily throttled the request", domain: nsError.domain)
        case 4: return HelperFailure("no_results", "Apple Maps found no matching place", domain: nsError.domain)
        case 5: return HelperFailure("directions_not_found", "Apple Maps found no route", domain: nsError.domain)
        case 6: return HelperFailure("mapkit_decoding_failed", "Apple Maps returned data that could not be decoded", domain: nsError.domain)
        default: break
        }
    }
    if nsError.domain == NSURLErrorDomain {
        return HelperFailure("network_unavailable", "Apple Maps could not be reached", domain: nsError.domain)
    }
    return HelperFailure(fallback, bounded(nsError.localizedDescription) ?? "Apple Maps request failed", domain: nsError.domain)
}

private func writeJSON<Value: Encodable>(_ value: Value) throws {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    let data = try encoder.encode(value)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0A]))
}

@main
private struct AppleMapsHelper {
    @MainActor
    static func main() async {
        var action: String?
        do {
            let input = FileHandle.standardInput.readDataToEndOfFile()
            let request = try JSONDecoder().decode(Request.self, from: input)
            action = request.action
            guard request.protocolVersion == protocolVersion else {
                throw HelperFailure("protocol_mismatch", "Expected protocol version \(protocolVersion)")
            }
            switch request.action {
            case "health":
                try writeJSON(SuccessEnvelope(action: request.action, data: HealthOutput(protocolVersion: protocolVersion)))
            case "search":
                try writeJSON(SuccessEnvelope(action: request.action, data: try await runSearch(request)))
            case "lookup":
                try writeJSON(SuccessEnvelope(action: request.action, data: try await runLookup(request)))
            case "reverse_geocode":
                try writeJSON(SuccessEnvelope(action: request.action, data: try await runReverseGeocode(request)))
            case "directions":
                try writeJSON(SuccessEnvelope(action: request.action, data: try await runDirections(request)))
            case "eta":
                try writeJSON(SuccessEnvelope(action: request.action, data: try await runETA(request)))
            default:
                throw HelperFailure("invalid_action", "Unsupported action: \(request.action)")
            }
        } catch let failure as HelperFailure {
            try? writeJSON(ErrorEnvelope(
                action: action,
                error: ErrorDetail(code: failure.code, message: bounded(failure.message) ?? "Apple Maps request failed", domain: failure.domain)
            ))
        } catch let decodingError as DecodingError {
            FileHandle.standardError.write(Data("Invalid JSON request: \(decodingError)\n".utf8))
            try? writeJSON(ErrorEnvelope(
                action: action,
                error: ErrorDetail(code: "invalid_json", message: "The helper request was not valid JSON", domain: nil)
            ))
        } catch {
            let failure = mapFailure(error, fallback: "internal_error")
            try? writeJSON(ErrorEnvelope(
                action: action,
                error: ErrorDetail(code: failure.code, message: bounded(failure.message) ?? "Apple Maps request failed", domain: failure.domain)
            ))
        }
    }
}
