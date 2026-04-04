import Foundation

enum AppConfiguration {
    static var environmentName: String {
        bundleValue(for: "PRAY_APP_ENVIRONMENT", fallback: "Development")
    }

    static var defaultAPIBaseURL: String {
        bundleValue(for: "PRAY_API_BASE_URL", fallback: "http://18.116.62.251")
    }

    private static func bundleValue(for key: String, fallback: String) -> String {
        guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? String,
              !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return fallback
        }

        return value
    }
}
