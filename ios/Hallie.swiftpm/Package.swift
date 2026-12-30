// swift-tools-version: 5.9
// Swift Playgrounds version of the Hallie app. Open this folder in Swift
// Playgrounds on iPad, then App Settings > Upload to App Store Connect.
import PackageDescription
import AppleProductTypes

let package = Package(
    name: "Hallie",
    platforms: [.iOS("17.0")],
    products: [
        .iOSApplication(
            name: "Hallie",
            targets: ["AppModule"],
            bundleIdentifier: "TJBAPP",
            teamIdentifier: "6WX7A54624",
            displayVersion: "0.1",
            bundleVersion: "1",
            appIcon: .asset("AppIcon"),
            supportedDeviceFamilies: [.pad, .phone],
            supportedInterfaceOrientations: [
                .portrait,
                .landscapeRight,
                .landscapeLeft,
            ]
        )
    ],
    dependencies: [
        .package(url: "https://github.com/mattt/llama.swift", "2.9999.0"..<"3.0.0")
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            dependencies: [.product(name: "LlamaSwift", package: "llama.swift")],
            path: "."
        )
    ]
)
