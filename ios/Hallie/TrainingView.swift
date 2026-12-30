import SwiftUI

@MainActor
final class TrainingModel: ObservableObject {
    @Published var examples: [TrainingExample] = []
    @Published var status = ""
    @Published var error = ""
    @Published var result: TrainingResult?
    @Published var verdict = ""
    @Published var busy = false
    static let needed = 15   // of each kind

    private let trainer = Trainer()
    private var task: Task<Void, Never>?
    private static var file: URL { Trainer.folder.appendingPathComponent("examples.json") }

    init() {
        if let d = try? Data(contentsOf: Self.file) { examples = (try? JSONDecoder().decode([TrainingExample].self, from: d)) ?? [] }
    }
    func count(_ hide: Bool) -> Int { examples.filter { $0.hide == hide }.count }
    var ready: Bool { count(true) >= Self.needed && count(false) >= Self.needed }

    /// One comment per line.
    func add(_ text: String, hide: Bool) {
        for raw in text.components(separatedBy: .newlines) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.isEmpty || examples.contains(where: { $0.text == line }) { continue }
            examples.insert(TrainingExample(text: line, hide: hide, test: count(hide) % 5 == 4), at: 0)
        }
        save()
    }
    func remove(_ id: UUID) { examples.removeAll { $0.id == id }; save() }
    private func save() {
        do { try JSONEncoder().encode(examples).write(to: Self.file, options: [.atomic, .completeFileProtection]); error = "" }
        catch { self.error = "Your examples could not be saved." }
    }

    private func run(_ work: @escaping @MainActor (@escaping @Sendable (String) -> Void) async throws -> Void) {
        guard !busy else { return }
        busy = true; error = ""; verdict = ""
        UIApplication.shared.isIdleTimerDisabled = true
        task = Task {
            do { try await work { s in Task { @MainActor in if self.busy { self.status = s } } } }
            catch is CancellationError { error = "Stopped. She is unchanged." }
            catch { self.error = error.localizedDescription }
            busy = false; status = ""
            UIApplication.shared.isIdleTimerDisabled = false
        }
    }
    func train() {
        let all = examples
        result = nil
        run { report in self.result = try await self.trainer.train(all, report) }
    }
    func test(_ text: String) {
        run { report in
            try await self.trainer.prepare(report)
            self.verdict = try await self.trainer.wouldHide(text) ? "She would flag this one to hide." : "She would keep this one."
        }
    }
    /// iOS does not let an app use the GPU in the background.
    func stop() { task?.cancel() }
    func forget() { result = nil; run { _ in await self.trainer.forget() } }
}

struct TrainingView: View {
    @StateObject private var m = TrainingModel()
    @Environment(\.scenePhase) private var phase
    @State private var text = ""
    @State private var trial = ""
    @State private var asking = false

    var body: some View {
        AdminPage(title: "Teach Hallie", subtitle: "Train a small model on this device's own GPU to spot the comments you would hide. She only gives an opinion here. She never hides anything.") {
            Panel(title: "Examples") {
                Note("Type or paste comments, one per line, then say what you would do with them. They stay on this device.")
                area("Comments, one per line", $text)
                HStack {
                    Button("Hide") { m.add(text, hide: true); text = "" }.buttonStyle(.borderedProminent).tint(Theme.bad)
                    Button("Keep") { m.add(text, hide: false); text = "" }.buttonStyle(.borderedProminent).tint(Theme.good)
                }.disabled(m.busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                Note("\(m.count(true)) hide · \(m.count(false)) keep. Training needs at least \(TrainingModel.needed) of each. One in five is held back to test her.", Theme.dim)
            }
            Panel(title: "Train") {
                if m.busy {
                    ProgressView()
                    if !m.status.isEmpty { Note(m.status) }
                    Button("Stop", role: .destructive) { m.stop() }.buttonStyle(.bordered)
                } else {
                    BigButton(title: "Train on this device", disabled: !m.ready) { m.train() }
                    Note("Keep the app open while she trains. The first time also downloads the training model.", Theme.dim)
                }
                if !m.error.isEmpty { Note(m.error, Theme.warn) }
                if let r = m.result {
                    Note("Before: \(r.before) of \(r.total) right. After: \(r.after) of \(r.total) right.", Theme.pink)
                    Note(r.kept ? "Better, so the new version is saved." : "Not better, so the old version stays.", r.kept ? Theme.good : Theme.warn)
                    Note("\(Int(r.seconds)) seconds · \(r.peakMB) MB of GPU memory at most", Theme.dim)
                }
            }
            Panel(title: "Try her") {
                area("A comment to judge", $trial)
                Button("Ask her") { m.test(trial) }.buttonStyle(.borderedProminent).tint(Theme.purple)
                    .disabled(m.busy || trial.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                if !m.verdict.isEmpty { Note(m.verdict, Theme.title) }
                Button("Forget what she learned", role: .destructive) { asking = true }.buttonStyle(SiteButton()).disabled(m.busy)
            }
            if !m.examples.isEmpty {
                Panel(title: "Your examples (\(m.examples.count))") {
                    ForEach(m.examples) { e in
                        HStack(alignment: .top) {
                            Note(e.hide ? "Hide" : "Keep", e.hide ? Theme.bad : Theme.good)
                            Text(e.text).font(.footnote).foregroundStyle(Theme.lilac)
                            Spacer()
                            Button { m.remove(e.id) } label: { Image(systemName: "trash") }.buttonStyle(SiteButton()).disabled(m.busy).accessibilityLabel("Delete example")
                        }
                    }
                }
            }
        }
        .onChange(of: phase) { _, new in if new != .active { m.stop() } }
        .onDisappear { m.stop() }
        .confirmationDialog("Forget what she learned? Your examples stay.", isPresented: $asking, titleVisibility: .visible) {
            Button("Forget", role: .destructive) { m.forget() }
        }
    }
    private func area(_ placeholder: String, _ value: Binding<String>) -> some View {
        TextField(placeholder, text: value, axis: .vertical).lineLimit(3...10)
            .padding(12).background(Theme.field, in: RoundedRectangle(cornerRadius: 8)).foregroundStyle(.white)
    }
}
