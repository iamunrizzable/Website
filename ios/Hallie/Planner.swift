import EventKit
import Foundation

/// Reminders and the calendar, on the phone itself. The app reads the time out of the message, not the model:
/// she mixes up dates. Nothing is added before the user taps Confirm.
enum Planner {
    static let add = "\\bremind me\\b(?! (what|who|whose|why|how|where|when|which|of|again)\\b)|\\b(set|make|create|add)\\b (me )?(a |an |another )?(\\w+ )?reminder\\b|\\b(add|put)\\b.*\\b(to|on|in) my (reminders|calendar)\\b"
    static let look = "\\b(what('?s| is| do i have)?|show|check|read|any(thing)?|do i have|see|open)\\b.*\\b(my (calendar|agenda|appointments?|meetings?)|on my schedule)\\b|\\bdo i have (any |an? )?(appointments?|meetings?|events?)\\b"
    static func says(_ text: String, _ p: String) -> Bool { text.range(of: p, options: [.regularExpression, .caseInsensitive]) != nil }

    static let when = "When? Give me a day or a time, like \"tomorrow at 7\"."
    static let what = "What should I remind you about, and when?"
    static let gone = "That one expired, so nothing was added. Ask me again."

    enum Every: Equatable { case day, week }
    struct Plan: Equatable {
        var title: String, date: Date, event: Bool, every: Every?
        func summary(_ now: Date = Date()) -> String {
            let c = Calendar.current
            let time = date.formatted(date: .omitted, time: .shortened)
            let day = c.isDate(date, inSameDayAs: now) ? "Today" : c.isDate(date, inSameDayAs: now.addingTimeInterval(86400)) ? "Tomorrow" : date.formatted(.dateTime.weekday(.wide).month().day())
            let often = every == .day ? "Every day, starting \(day == "Today" || day == "Tomorrow" ? day.lowercased() : day)" : every == .week ? "Every \(date.formatted(.dateTime.weekday(.wide))), starting \(date.formatted(.dateTime.month().day()))" : day
            return "\(event ? "Add to your calendar" : "Set a reminder"): \(title)\n\(often) at \(time)"
        }
    }
    enum Read: Equatable { case plan(Plan), noTime, noTitle, past }

    // MARK: Reading the message
    static func read(_ text: String, now: Date = Date(), calendar c: Calendar = .current) -> Read {
        var s = " " + text.replacingOccurrences(of: "’", with: "'").replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression) + " "
        /// Takes the first match out of the message and returns its groups.
        func take(_ p: String) -> [String]? {
            guard let r = try? NSRegularExpression(pattern: p, options: .caseInsensitive), let m = r.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)), let whole = Range(m.range, in: s) else { return nil }
            let g = (0..<m.numberOfRanges).map { i in Range(m.range(at: i), in: s).map { String(s[$0]).lowercased() } ?? "" }
            s.replaceSubrange(whole, with: " ")
            return g
        }
        let event = says(text, "\\bcalendar\\b")
        let weekdays = "(sun|mon|tues|wednes|thurs|fri|satur)day"
        let names = ["sun", "mon", "tues", "wednes", "thurs", "fri", "satur"]
        let today = c.startOfDay(for: now)
        func plus(_ days: Int) -> Date { c.date(byAdding: .day, value: days, to: today) ?? today }
        func next(_ name: String) -> Date {
            let ahead = ((names.firstIndex(of: name) ?? 0) + 1 - c.component(.weekday, from: now) + 7) % 7
            return plus(ahead == 0 ? 7 : ahead)
        }

        var every: Every?, day: Date?, part = "", exact: Date?, sameDay = false
        if let g = take("\\b(?:every ?day|daily|each day|every (morning|afternoon|evening|night))\\b") { every = .day; part = g[1] }
        else if let g = take("\\b(?:every|each) \(weekdays)s?\\b") { every = .week; day = next(g[1]); sameDay = c.component(.weekday, from: now) == (names.firstIndex(of: g[1]) ?? 0) + 1 }
        else if take("\\b(?:every week|weekly)\\b") != nil { every = .week }

        if let g = take("\\bin (?:about )?(\\d+|an?|half an|a couple(?: of)?|two|three|five|ten) (min(?:ute)?|hour|hr|day|week)s?\\b") {
            let n: Double = ["a": 1, "an": 1, "half an": 0.5, "a couple": 2, "a couple of": 2, "two": 2, "three": 3, "five": 5, "ten": 10][g[1]] ?? Double(g[1]) ?? 1
            if g[2].hasPrefix("day") || g[2].hasPrefix("week") { day = plus(min(Int(n) * (g[2].hasPrefix("week") ? 7 : 1), 3650)) }
            else { exact = now.addingTimeInterval(min(n, 100_000) * (g[2].hasPrefix("m") ? 60 : 3600)) }
        }
        if day == nil {
            if take("\\b(?:on |by )?(?:the )?day after tomorrow\\b") != nil { day = plus(2) }
            else if take("\\b(?:by )?(?:tomorrow|tmrw|tmr)\\b") != nil { day = plus(1) }
            else if take("\\b(?:later )?today\\b") != nil { day = today }
            else if take("\\btonight\\b") != nil { day = today; part = "night" }
            else if let g = take("\\b(?:on |by |this |next )*\(weekdays)\\b") { day = next(g[1]) }
            else if let g = take("\\b(?:on |by )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b") ?? take("\\b(?:on |by )?(\\d{1,2})/(\\d{1,2})\\b") {
                let months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
                let month = months.firstIndex(of: g[1]).map { $0 + 1 } ?? Int(g[1]) ?? 0, dayOf = Int(g[2]) ?? 0
                if (1...12).contains(month), (1...31).contains(dayOf) {
                    // The next time that date comes, today included.
                    day = c.nextDate(after: today.addingTimeInterval(-1), matching: DateComponents(month: month, day: dayOf, hour: 0), matchingPolicy: .strict)
                }
            }
        }
        if part.isEmpty, let g = take("\\b(?:in the |this |at )?(morning|afternoon|evening|night)\\b") { part = g[1] }

        var hour: Int?, minute = 0, sure = false
        if let g = take("\\b(?:at |by |around |for )?(\\d{1,2})(?::(\\d{2}))? ?([ap])\\.?m\\b\\.?") {
            let h = Int(g[1]) ?? 99
            if (1...12).contains(h) { hour = h % 12 + (g[3] == "p" ? 12 : 0); minute = Int(g[2]) ?? 0; sure = true }
        } else if let g = take("\\b(?:at |by |around )?(noon|midnight)\\b") { hour = g[1] == "noon" ? 12 : 0; sure = true
            if hour == 0, let d = day, part != "night" { day = c.date(byAdding: .day, value: 1, to: d) } else if hour == 0, day != nil { day = plus(1) }
        } else if let g = take("\\b(?:at|by|around) (\\d{1,2})(?::(\\d{2}))?\\b(?!/)") {
            hour = Int(g[1]); minute = Int(g[2]) ?? 0; sure = (hour ?? 0) > 12
        }
        if let h = hour, h > 23 || minute > 59 { return .noTime }

        // MARK: What it is about
        for p in ["^[\\s,]*(?:(?:hey|hi|ok|okay|yo|hallie|please|can you|could you|would you|will you)[\\s,]+)+", "\\bremind me\\b(?: (?:to|about|that)\\b)?", "\\b(?:set|make|create|add) (?:me )?(?:a |an |another )?reminder\\b(?: (?:to|about|for|that)\\b)?",
                  "\\b(?:to|on|in) my (?:reminders|calendar)\\b", event ? "^\\s*(?:add|put)\\b(?: (?:a|an|the)\\b)?" : "^\\s*(?:add|put)\\b", "[\\s,]+(?:please|thanks|thank you|hallie)[\\s.!?]*$"] { _ = take(p) }
        s = s.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
        // What a removed time leaves behind: "to post at" and the like.
        for _ in 0..<3 {
            s = s.trimmingCharacters(in: CharacterSet(charactersIn: " ,.!?;:-"))
            s = s.replacingOccurrences(of: "\\s(?:at|on|for|by|in|to|and|the|around)$|^(?:to|for|about|at|on|and|that)\\s|^(?:to|for|about|at|on|and|that)$", with: "", options: [.regularExpression, .caseInsensitive])
        }
        let title = s.prefix(1).uppercased() + s.dropFirst().prefix(199)

        // MARK: When it is
        let date: Date
        if let exact { date = exact }
        else {
            if hour == nil {
                guard day != nil || every != nil || !part.isEmpty else { return title.isEmpty ? .noTitle : .noTime }
                hour = ["morning": 9, "afternoon": 13, "evening": 18, "night": 20][part] ?? 9; sure = true
            }
            var h = hour ?? 9
            func at(_ d: Date, _ h: Int) -> Date { c.date(bySettingHour: h, minute: minute, second: 0, of: d) ?? d }
            if !sure {
                if ["afternoon", "evening", "night"].contains(part) { h = h % 12 + 12 }
                else if part == "morning" { h = h % 12 }
                else if let day, !c.isDate(day, inSameDayAs: now) { h = h == 12 ? 12 : h < 7 ? h + 12 : h }
                else { // the next time a clock shows it, skipping the small hours
                    let both = [h % 12, h % 12 + 12].filter { $0 >= 7 }
                    h = both.first { at(today, $0) > now } ?? both.first ?? h
                }
            }
            if sameDay, at(today, h) > now { day = today }   // "every Monday" said on a Monday morning
            var d = at(day ?? today, h)
            if d <= now {
                if day != nil, every == nil { return .past }
                d = at(plus(every == .week ? 7 : 1), h)
            }
            date = d
        }
        guard title.count > 1 else { return .noTitle }
        return .plan(Plan(title: title, date: date, event: event, every: every))
    }

    // MARK: The phone's own reminders and calendar
    @MainActor private static let store = EKEventStore()
    struct Problem: LocalizedError { let errorDescription: String? }

    @MainActor static func save(_ p: Plan) async throws -> String {
        let rule = p.every.map { EKRecurrenceRule(recurrenceWith: $0 == .day ? .daily : .weekly, interval: 1, end: nil) }
        if p.event {
            guard try await store.requestFullAccessToEvents() else { throw Problem(errorDescription: "I need permission first. Turn on Calendars for this app in the Settings app, then tap Confirm again.") }
            guard let list = store.defaultCalendarForNewEvents else { throw Problem(errorDescription: "This device has no calendar to add to.") }
            let e = EKEvent(eventStore: store)
            e.title = p.title; e.startDate = p.date; e.endDate = p.date.addingTimeInterval(3600); e.calendar = list
            e.addAlarm(EKAlarm(relativeOffset: -900))
            if let rule { e.addRecurrenceRule(rule) }
            try store.save(e, span: .futureEvents, commit: true)
            return "Done. It's on your calendar, and you'll get an alert 15 minutes before."
        }
        guard try await store.requestFullAccessToReminders() else { throw Problem(errorDescription: "I need permission first. Turn on Reminders for this app in the Settings app, then tap Confirm again.") }
        guard let list = store.defaultCalendarForNewReminders() else { throw Problem(errorDescription: "This device has no Reminders list to add to.") }
        let r = EKReminder(eventStore: store)
        r.title = p.title; r.calendar = list
        r.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: p.date)
        r.addAlarm(EKAlarm(absoluteDate: p.date))
        if let rule { r.addRecurrenceRule(rule) }
        try store.save(r, commit: true)
        return "Done. It's in your Reminders app."
    }

    /// Which days a question about the calendar is about.
    static func days(_ text: String, now: Date = Date(), calendar c: Calendar = .current) -> (from: Date, to: Date, name: String) {
        let today = c.startOfDay(for: now)
        func span(_ first: Int, _ count: Int, _ name: String) -> (from: Date, to: Date, name: String) {
            let from = c.date(byAdding: .day, value: first, to: today) ?? today
            return (from, c.date(byAdding: .day, value: count, to: from) ?? from, name)
        }
        if says(text, "\\btomorrow\\b") { return span(1, 1, "tomorrow") }
        if says(text, "\\bweek(end)?\\b|\\b(coming up|upcoming|next few days)\\b") { return span(0, 7, "in the next 7 days") }
        for (n, day) in ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].enumerated() where says(text, "\\b\(day)\\b") {
            return span((n + 1 - c.component(.weekday, from: now) + 7) % 7, 1, "on \(day.capitalized)")
        }
        return span(0, 1, "today")
    }
    @MainActor static func events(_ text: String) async -> String {
        guard (try? await store.requestFullAccessToEvents()) == true else { return "I need permission to see your calendar. Turn on Calendars for this app in the Settings app, then ask me again." }
        let span = days(text)
        let found = store.events(matching: store.predicateForEvents(withStart: span.from, end: span.to, calendars: nil)).sorted { $0.startDate < $1.startDate }
        guard !found.isEmpty else { return "Nothing on your calendar \(span.name)." }
        let many = span.to.timeIntervalSince(span.from) > 90_000
        let lines = found.prefix(20).map { e in
            (many ? e.startDate.formatted(.dateTime.weekday(.abbreviated).month().day()) + ", " : "") + (e.isAllDay ? "all day" : e.startDate.formatted(date: .omitted, time: .shortened)) + ": " + (e.title ?? "No title")
        }
        return "Here's what you have \(span.name):\n" + lines.joined(separator: "\n") + (found.count > 20 ? "\nAnd \(found.count - 20) more." : "")
    }
}
