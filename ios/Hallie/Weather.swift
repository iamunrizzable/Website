import CoreLocation
import Foundation

/// The real forecast, from the US National Weather Service (free, no key, run by the US government).
/// Apple turns the city into a spot on the map. Only the place the user typed leaves the phone.
enum Weather {
    static let about = "\\bweather\\b|\\bforecast (for|in|today|tonight|tomorrow|this)\\b|\\b(will|is) it (going to |gonna |supposed to )?(be )?(rain|snow|storm|sunny|hot|cold|windy)\\w*\\b|\\bhow (hot|cold) is it\\b|\\btemperature (in|outside|today|tonight|tomorrow|right now)\\b|\\bneed (an umbrella|a jacket)\\b"
    static let other = "\\b(write|caption|script|poem|joke|song|lyrics|ideas?|email|sales|under the weather|weather the|in here|history|yesterday|last (night|week|month|year)|climate|why|apps?|channel)\\b"
    static func wants(_ text: String) -> Bool { Knows.says(text, about) && !Knows.says(text, other) }

    static let which = "Which city? Give me the city and state and I'll check the forecast."
    static let failed = "I couldn't reach the National Weather Service just now, so I'm not going to guess. Try me again in a minute."
    static let intro = "THE REAL FORECAST from the National Weather Service, loaded just now. Answer only what the user asked, in one to three short sentences, from these facts and in your own voice. Use only the numbers written here. Temperatures are Fahrenheit. If a day they asked about is not here, say the forecast does not go that far. Mention an alert first if there is one."

    /// The place in the message, or nil when none was named.
    static func place(_ text: String) -> String? {
        func drop(_ s: String, _ p: String) -> String { s.replacingOccurrences(of: p, with: " ", options: [.regularExpression, .caseInsensitive]) }
        var s = text.replacingOccurrences(of: "’", with: "'")
        s = drop(s, "\\b(for |on |in |over |during )?(the )?(rest of )?(the |this |next )?(today|tonight|tomorrow|right now|now|currently|week(end)?|morning|afternoon|evening|night|day|(mon|tues|wednes|thurs|fri|satur|sun)day)('s)?\\b")
        s = drop(s, "\\b(in|for|over) (the )?(next |coming )?(\\d+|a few|few|two|three|five|seven|ten) (days?|hours?)\\b")
        s = drop(s, "[?!.\"]")
        if let r = s.range(of: "\\b(in|near|around|at|for)\\s+(?!.*\\b(in|near|around|at|for)\\s)", options: [.regularExpression, .caseInsensitive]) { s = String(s[r.upperBound...]) }
        s = drop(s, "\\b(hey|hi|ok|hallie|please|thanks|thank you|can|could|you|give|get|tell|show|check|look up|find|me|us|i|need|want|know|to|what'?s?|how'?s?|hows|is|it|the|a|an|will|be|going|gonna|supposed|do|does|looking|look|like|weather|forecast|temperature|rain\\w*|snow\\w*|storm\\w*|sunny|hot|cold|windy|umbrella|jacket|outside|here|there|about|and|or|of|in|for|at|near|around|current|local|report|update|so|bring)\\b")
        s = s.split(whereSeparator: \.isWhitespace).joined(separator: " ").trimmingCharacters(in: CharacterSet(charactersIn: " ,'-"))
        return s.count < 2 ? nil : String(s.prefix(80))
    }

    enum Answer { case facts(String), notFound, abroad, failed }

    static func look(up place: String) async -> Answer {
        let spots: [CLPlacemark]
        do { spots = try await CLGeocoder().geocodeAddressString(place) }
        catch { return (error as? CLError)?.code == .network ? .failed : .notFound }
        guard let spot = spots.first, let at = spot.location?.coordinate else { return .notFound }
        guard ["US", "PR", "GU", "VI", "AS", "MP"].contains(spot.isoCountryCode ?? "") else { return .abroad }
        let name = [spot.locality, spot.administrativeArea].compactMap { $0 }.joined(separator: ", ")
        guard let told = await facts(name: name.isEmpty ? place : name, wide: spot.locality == nil, at.latitude, at.longitude) else { return .failed }
        return .facts(told)
    }

    static func facts(name: String, wide: Bool, _ latitude: Double, _ longitude: Double) async -> String? {
        let us = Locale(identifier: "en_US_POSIX")
        let point = String(format: "%.4f,%.4f", locale: us, latitude, longitude)
        guard let spot = await get("https://api.weather.gov/points/\(point)")?["properties"] as? JSON,
              let daily = spot["forecast"] as? String, let hourly = spot["forecastHourly"] as? String else { return nil }
        async let days = get(daily)
        async let hours = get(hourly)
        async let warnings = get("https://api.weather.gov/alerts/active?point=\(point)")
        return text(name: name, wide: wide, days: periods(await days), hour: periods(await hours).first,
                    alerts: (await warnings?["features"] as? [JSON] ?? []).compactMap { ($0["properties"] as? JSON)?["headline"] as? String })
    }

    static func text(name: String, wide: Bool, days: [JSON], hour: JSON?, alerts: [String]) -> String? {
        guard !days.isEmpty else { return nil }
        func line(_ p: JSON) -> String {
            var s = "\((p["temperature"] as? NSNumber)?.intValue ?? 0)°, \(p["shortForecast"] as? String ?? "")"
            if let rain = ((p["probabilityOfPrecipitation"] as? JSON)?["value"] as? NSNumber)?.intValue { s += ", \(rain)% chance of rain" }
            if let wind = p["windSpeed"] as? String, !wind.isEmpty { s += ", wind \(wind)" }
            return s
        }
        var lines = ["Place: \(name)" + (wide ? " (a spot in the middle of it; say a city would be more exact)" : "")]
        lines += alerts.prefix(2).map { "ALERT: \($0)" }
        if let hour { lines.append("Right now: \(line(hour))") }
        lines += days.prefix(14).map { "\($0["name"] as? String ?? ""): \(($0["isDaytime"] as? Bool ?? true) ? "high" : "low") \(line($0))" }
        return intro + "\n" + lines.joined(separator: "\n")
    }

    private static func periods(_ j: JSON?) -> [JSON] { (j?["properties"] as? JSON)?["periods"] as? [JSON] ?? [] }

    /// Asks once more before giving up. Only ever talks to the weather service.
    private static func get(_ address: String) async -> JSON? {
        guard let url = URL(string: address), url.scheme == "https", url.host == "api.weather.gov" else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 12)
        request.setValue("application/geo+json", forHTTPHeaderField: "Accept")
        request.setValue("weather-lookup", forHTTPHeaderField: "User-Agent")
        for turn in 0..<2 {
            if turn > 0 { try? await Task.sleep(for: .seconds(1)) }
            if let (data, reply) = try? await URLSession.shared.data(for: request), (reply as? HTTPURLResponse)?.statusCode == 200 {
                return try? JSONSerialization.jsonObject(with: data) as? JSON
            }
        }
        return nil
    }
}
