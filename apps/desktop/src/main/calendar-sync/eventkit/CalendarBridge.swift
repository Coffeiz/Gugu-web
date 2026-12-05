import EventKit
import Foundation

@main
struct CalendarBridge {
    static func main() async {
        if Array(CommandLine.arguments.dropFirst()) == ["watch"] {
            await watch()
            return
        }
        do {
            let result = try await read(Array(CommandLine.arguments.dropFirst()))
            FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: result))
        } catch {
            FileHandle.standardOutput.write(Data("{\"error\":\"eventkit_failed\"}".utf8))
        }
    }

    static func watch() async {
        let store = EKEventStore()
        let status = EKEventStore.authorizationStatus(for: .event)
        if #available(macOS 14.0, *) {
            guard status == .fullAccess else { return }
        } else {
            guard status == .authorized else { return }
        }
        let center = NotificationCenter.default
        let (changes, continuation) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
        let observer = center.addObserver(forName: .EKEventStoreChanged, object: store, queue: nil) { _ in
            continuation.yield(())
        }
        defer {
            center.removeObserver(observer)
            continuation.finish()
            withExtendedLifetime(store) {}
        }
        for await _ in changes {
            FileHandle.standardOutput.write(Data("changed\n".utf8))
        }
    }

    static func read(_ args: [String]) async throws -> Any {
        let store = EKEventStore()
        if args == ["authorize"] {
            if #available(macOS 14.0, *) {
                return ["authorized": try await store.requestFullAccessToEvents()]
            }
            return ["authorized": try await store.requestAccess(to: .event)]
        }
        let status = EKEventStore.authorizationStatus(for: .event)
        if #available(macOS 14.0, *) {
            guard status == .fullAccess else { return ["error": "access_denied"] }
        } else {
            guard status == .authorized else { return ["error": "access_denied"] }
        }
        let calendars = store.calendars(for: .event)
        if args == ["calendars"] {
            return calendars.map { ["id": $0.calendarIdentifier, "label": $0.title] }
        }
        let iso = ISO8601DateFormatter()
        guard args.count == 4, args[0] == "events", let from = iso.date(from: args[2]),
              let to = iso.date(from: args[3]), to > from, to.timeIntervalSince(from) <= 400 * 86_400 else {
            return ["error": "invalid_request"]
        }
        guard let calendar = calendars.first(where: { $0.calendarIdentifier == args[1] }) else {
            return ["error": "calendar_missing"]
        }
        let events = store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: [calendar]))
        guard events.count <= 20_000 else { return ["error": "too_many_events"] }
        let day = DateFormatter()
        day.locale = Locale(identifier: "en_US_POSIX")
        day.calendar = Calendar(identifier: .gregorian)
        day.dateFormat = "yyyy-MM-dd"
        return events.compactMap { event -> [String: Any]? in
            guard event.status != .canceled, let start = event.startDate, let end = event.endDate else { return nil }
            day.timeZone = event.timeZone ?? .current
            func time(_ value: Date) -> [String: String] {
                if event.isAllDay { return ["date": day.string(from: value)] }
                var result = ["dateTime": iso.string(from: value)]
                result["timeZone"] = event.timeZone?.identifier
                return result
            }
            var result: [String: Any] = [
                "id": "\(event.calendarItemIdentifier):\(iso.string(from: event.occurrenceDate ?? start))",
                "title": event.title ?? "无标题日程",
                "start": time(start), "end": time(end)
            ]
            result["description"] = event.notes
            result["location"] = event.location
            return result
        }
    }
}
