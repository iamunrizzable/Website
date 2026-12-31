import Foundation

/// TikTok's last good answers, kept on this device for a few minutes so that closing and reopening the app
/// does not ask TikTok for everything again. The file is locked by iOS while the device is locked, is never
/// backed up, and goes away on Disconnect.
struct Kept {
    static let fresh: TimeInterval = 10 * 60, oldest: TimeInterval = 24 * 3600
    private struct Item: Codable { let at: Date; let data: Data }
    private let file: URL
    private var items: [String: Item]

    init(file: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("tiktok-kept.json")) {
        self.file = file
        items = (try? JSONDecoder().decode([String: Item].self, from: Data(contentsOf: file))) ?? [:]
    }
    /// An answer no older than `within`.
    func get(_ key: String, within: TimeInterval, now: Date = Date()) -> [String: Any]? {
        guard let i = items[key], (0..<within).contains(now.timeIntervalSince(i.at)) else { return nil }
        return (try? JSONSerialization.jsonObject(with: i.data)) as? [String: Any]
    }
    mutating func put(_ key: String, _ json: [String: Any], now: Date = Date()) {
        guard let data = try? JSONSerialization.data(withJSONObject: json) else { return }
        items = items.filter { now.timeIntervalSince($0.value.at) < Self.oldest }
        items[key] = Item(at: now, data: data)
        if let all = try? JSONEncoder().encode(items) { try? all.write(to: file, options: [.atomic, .completeFileProtection]) }
    }
    mutating func clear() { items = [:]; try? FileManager.default.removeItem(at: file) }
}
