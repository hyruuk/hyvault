import Foundation
import Security

// Include this file in both targets. Pin the deployment before entering a credential.
enum Vault {
    static let site = URL(string: "https://example.invalid")!
    static let kind = "HyvaultToday"
    enum Failure: Error { case configuration, token, response }

    struct Token: Codable, Sendable {
        let id: String
        let secret: String
    }

    private static func query() throws -> [String: Any] {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "VaultKeychainGroup") as? String,
              !group.isEmpty, !group.contains("$"), site.host != "example.invalid"
        else { throw Failure.configuration }
        return [kSecClass as String: kSecClassGenericPassword,
                kSecAttrAccessGroup as String: group,
                kSecAttrService as String: site.absoluteString,
                kSecAttrAccount as String: "widget"]
    }

    static func change(_ token: Token?) throws {
        var item = try query()
        guard let token else {
            let code = SecItemDelete(item as CFDictionary)
            guard code == errSecSuccess || code == errSecItemNotFound else { throw Failure.token }
            return
        }
        let fields: [String: Any] = [
            kSecValueData as String: try JSONEncoder().encode(token),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        let result = SecItemUpdate(item as CFDictionary, fields as CFDictionary)
        if result == errSecSuccess { return }
        guard result == errSecItemNotFound else { throw Failure.token }
        item.merge(fields) { _, value in value }
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw Failure.token }
    }

    static func read() throws -> Token {
        var item = try query()
        item[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(item as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { throw Failure.token }
        return try JSONDecoder().decode(Token.self, from: data)
    }

    private final class Direct: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    static func load(_ token: Token) async throws -> Feed {
        guard site.scheme == "https", site.host != "example.invalid",
              !token.id.isEmpty, !token.secret.isEmpty,
              (token.id + token.secret).utf8.allSatisfy({ (33...126).contains($0) }),
              let url = URL(string: "/widget?v=7", relativeTo: site)?.absoluteURL
        else { throw Failure.configuration }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue(token.id, forHTTPHeaderField: "CF-Access-Client-Id")
        request.setValue(token.secret, forHTTPHeaderField: "CF-Access-Client-Secret")
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.urlCache = nil
        let session = URLSession(configuration: config, delegate: Direct(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (data, response) = try await session.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              response.mimeType == "application/json", data.count <= 192 * 1024
        else { throw Failure.response }
        let feed = try JSONDecoder().decode(Feed.self, from: data)
        guard (1...10).contains(feed.settings.gallery.count), feed.titles.count <= 3,
              (0...1440).contains(feed.settings.minutes) else { throw Failure.response }
        return feed
    }
}

struct Feed: Decodable, Sendable {
    struct Scene: Decodable, Sendable {
        let label: String
        let shapes: [[Double]]
    }
    struct Settings: Decodable, Sendable {
        let minutes: Int
        let theme: String
        let showHeader: Bool
        let gallery: [Scene]
    }
    let titles: [String]
    let settings: Settings
}
