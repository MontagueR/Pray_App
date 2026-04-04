import Foundation

enum APIClientError: LocalizedError {
    case invalidURL
    case invalidResponse
    case api(code: String, message: String, statusCode: Int)

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "The API URL is invalid."
        case .invalidResponse:
            return "The server returned an unexpected response."
        case let .api(_, message, _):
            return message
        }
    }

    var isUnauthorized: Bool {
        if case let .api(_, _, statusCode) = self {
            return statusCode == 401
        }

        return false
    }
}

struct APIClient {
    var baseURL: String

    func request<T: Decodable>(
        path: String,
        method: String = "GET",
        token: String? = nil
    ) async throws -> T {
        try await request(path: path, method: method, token: token, body: Optional<EmptyBody>.none)
    }

    func request<T: Decodable, Body: Encodable>(
        path: String,
        method: String = "GET",
        token: String? = nil,
        body: Body? = nil
    ) async throws -> T {
        guard let url = makeURL(path: path) else {
            throw APIClientError.invalidURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        if let token {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        if let body {
            request.httpBody = try JSONEncoder().encode(body)
        }

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw APIClientError.invalidResponse
        }

        if (200 ..< 300).contains(httpResponse.statusCode) {
            do {
                return try JSONDecoder().decode(APIDataEnvelope<T>.self, from: data).data
            } catch {
                if T.self == EmptyResponse.self {
                    return EmptyResponse() as! T
                }

                throw error
            }
        }

        if let envelope = try? JSONDecoder().decode(APIErrorEnvelope.self, from: data) {
            throw APIClientError.api(
                code: envelope.error.code,
                message: envelope.error.message,
                statusCode: httpResponse.statusCode
            )
        }

        throw APIClientError.api(
            code: "HTTP_\(httpResponse.statusCode)",
            message: HTTPURLResponse.localizedString(forStatusCode: httpResponse.statusCode).capitalized,
            statusCode: httpResponse.statusCode
        )
    }

    func upload(data: Data, to uploadURL: String, mimeType: String) async throws {
        guard let url = URL(string: uploadURL) else {
            throw APIClientError.invalidURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = "PUT"
        request.setValue(mimeType, forHTTPHeaderField: "Content-Type")
        request.httpBody = data

        let (_, response) = try await URLSession.shared.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw APIClientError.invalidResponse
        }

        guard (200 ..< 300).contains(httpResponse.statusCode) else {
            throw APIClientError.api(
                code: "UPLOAD_FAILED",
                message: "Attachment upload failed with status \(httpResponse.statusCode).",
                statusCode: httpResponse.statusCode
            )
        }
    }

    private func makeURL(path: String) -> URL? {
        let trimmedBase = baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedPath = path.hasPrefix("/") ? path : "/\(path)"
        return URL(string: trimmedBase + normalizedPath)
    }
}

private struct EmptyBody: Encodable {}
