import CryptoKit
import Foundation

/// Downloads a model from Hugging Face into a folder, checks every file, and picks up where it left
/// off after a dropped connection. Used for Hallie herself and for Teach Hallie.
enum ModelFiles {
    static func complete(_ dir: URL) -> Bool { FileManager.default.fileExists(atPath: dir.appendingPathComponent(".complete").path) }

    static func download(_ repo: String, to dir: URL, progress: @escaping @Sendable (Double) -> Void) async throws {
        if complete(dir) { return }
        let fm = FileManager.default
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues(); values.isExcludedFromBackup = true
        var d = dir; try? d.setResourceValues(values)

        let base = "https://huggingface.co"
        let (list, _) = try await URLSession.shared.data(from: URL(string: "\(base)/api/models/\(repo)/tree/main")!)
        let files = ((try? JSONSerialization.jsonObject(with: list)) as? [JSON] ?? []).filter { f in
            let name = f.str("path") ?? ""
            return !name.contains("/") && [".json", ".safetensors", ".txt", ".jinja"].contains { name.hasSuffix($0) }
        }
        guard files.contains(where: { $0.str("path") == "tokenizer.json" }) else { throw SignInError("The model could not be found. Try again.") }
        let total = max(1, files.reduce(0.0) { $0 + ($1.num("size") ?? 0) })
        var done = 0.0
        for f in files {
            try Task.checkCancellation()
            let name = f.str("path") ?? "", size = f.num("size") ?? 0
            let dest = dir.appendingPathComponent(name)
            // Only checked files are ever moved into the folder, so one that is there is good.
            if !fm.fileExists(atPath: dest.path) {
                let before = done
                let tmp = try await FileDownload.get(URL(string: "\(base)/\(repo)/resolve/main/\(name)")!) { progress(min(1, (before + $0) / total)) }
                defer { try? fm.removeItem(at: tmp) }
                let got = (try fm.attributesOfItem(atPath: tmp.path)[.size] as? NSNumber)?.doubleValue ?? -1
                guard got == size else { throw SignInError("The download is incomplete. Try again.") }
                if let want = (f["lfs"] as? JSON)?.str("oid"), try sha256(tmp) != want { throw SignInError("The download did not match its checksum. Try again.") }
                try fm.moveItem(at: tmp, to: dest)
            }
            done += size
            progress(min(1, done / total))
        }
        try Data().write(to: dir.appendingPathComponent(".complete"))
    }

    private static func sha256(_ url: URL) throws -> String {
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        var hash = SHA256()
        while try autoreleasepool(invoking: {
            guard let part = try file.read(upToCount: 4 << 20), !part.isEmpty else { return false }
            hash.update(data: part)
            return true
        }) {}
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }
}

/// One file, with progress in bytes. A dropped connection continues instead of starting over.
private final class FileDownload: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
    private let progress: @Sendable (Double) -> Void
    private var continuation: CheckedContinuation<URL, Error>?
    private var saved: Result<URL, Error>?
    private init(_ progress: @escaping @Sendable (Double) -> Void) { self.progress = progress }

    static func get(_ url: URL, progress: @escaping @Sendable (Double) -> Void) async throws -> URL {
        var resume: Data?
        for attempt in 0..<8 {
            let one = FileDownload(progress)
            let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1
            let session = URLSession(configuration: .default, delegate: one, delegateQueue: queue)
            defer { session.finishTasksAndInvalidate() }
            let task = resume.map { session.downloadTask(withResumeData: $0) } ?? session.downloadTask(with: url)
            do {
                return try await withTaskCancellationHandler {
                    try await withCheckedThrowingContinuation { c in
                        queue.addOperation { one.continuation = c; task.resume() }
                    }
                } onCancel: { task.cancel() }
            } catch {
                try Task.checkCancellation()
                guard error is URLError, attempt < 7 else { throw error }
                resume = (error as NSError).userInfo[NSURLSessionDownloadTaskResumeData] as? Data
                try await Task.sleep(for: .seconds(2))
            }
        }
        throw SignInError("The download stopped. Try again.")
    }

    func urlSession(_ s: URLSession, downloadTask: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten w: Int64, totalBytesExpectedToWrite _: Int64) {
        progress(Double(w))
    }
    func urlSession(_ s: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        // An error page is not the model. 206 is the rest of a resumed file.
        let code = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 || code == 206 else { saved = .failure(SignInError("Hallie could not be downloaded (error \(code)). Try again.")); return }
        // The system deletes `location` after this returns, so move it first.
        let keep = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        saved = Result { try FileManager.default.moveItem(at: location, to: keep); return keep }
    }
    func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError e: Error?) {
        if let e { continuation?.resume(throwing: e) } else { continuation?.resume(with: saved ?? .failure(URLError(.unknown))) }
        continuation = nil
    }
}
