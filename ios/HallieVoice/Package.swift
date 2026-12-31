// swift-tools-version: 6.0
// Hallie's voice: the Kokoro speech model in Swift. Copied from github.com/mlalma (kokoro-ios 4d6d1d8,
// MisakiSwift 1.0.6, MLXUtilsLibrary 0.0.6; see each LICENSE) because those pin an older MLX than
// Hallie's model uses.
// The copied folders are not called "Resources": iPhone app signing refuses a bundle with a folder of that name.
import PackageDescription

let mlx: [Target.Dependency] = [.product(name: "MLX", package: "mlx-swift"), .product(name: "MLXNN", package: "mlx-swift")]

let package = Package(
  name: "HallieVoice",
  platforms: [.iOS(.v17)],
  products: [.library(name: "KokoroSwift", targets: ["KokoroSwift"])],
  dependencies: [
    .package(url: "https://github.com/ml-explore/mlx-swift", .upToNextMinor(from: "0.33.1")),
    .package(url: "https://github.com/weichsel/ZIPFoundation.git", from: "0.9.0"),
  ],
  targets: [
    .target(name: "MLXUtilsLibrary", dependencies: mlx + [.product(name: "ZIPFoundation", package: "ZIPFoundation")], exclude: ["LICENSE"]),
    .target(name: "MisakiSwift", dependencies: mlx + ["MLXUtilsLibrary"], exclude: ["LICENSE"], resources: [.copy("VoiceFiles")]),
    .target(name: "KokoroSwift", dependencies: mlx + [.product(name: "MLXRandom", package: "mlx-swift"), .product(name: "MLXFFT", package: "mlx-swift"), "MisakiSwift", "MLXUtilsLibrary"], exclude: ["LICENSE"], resources: [.copy("VoiceFiles")]),
  ],
  swiftLanguageModes: [.v5]
)
