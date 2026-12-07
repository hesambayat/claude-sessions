// swift-tools-version:5.10
// The native Mac shell for the sessions dashboard. Built into an app by build.sh.
import PackageDescription

let package = Package(
  name: "SessionsBoard",
  platforms: [.macOS(.v14)],
  targets: [
    .executableTarget(
      name: "SessionsBoard",
      path: "Sources/SessionsBoard",
      swiftSettings: [.enableExperimentalFeature("StrictConcurrency")]
    )
  ]
)
