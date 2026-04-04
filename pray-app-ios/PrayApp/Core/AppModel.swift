import Foundation
import UIKit

@MainActor
final class AppModel: ObservableObject {
    @Published var apiBaseURL: String = UserDefaults.standard.string(forKey: "apiBaseURL") ?? AppConfiguration.defaultAPIBaseURL
    @Published var session: Session?
    @Published var challengeID: String = ""
    @Published var me: MeResponse?
    @Published var feed: FeedResponse?
    @Published var notifications: [AppNotification] = []
    @Published var isBusy = false
    @Published var alertMessage: String?
    @Published var lastCreatedPrayerId: String?

    private let sessionKey = "pray.session"

    func bootstrap() async {
        guard session == nil else { return }
        if let data = UserDefaults.standard.data(forKey: sessionKey),
           let saved = try? JSONDecoder().decode(Session.self, from: data) {
            session = saved
            await refreshAuthenticatedData()
        }
    }

    func setAPIBaseURL(_ value: String) {
        apiBaseURL = value
        UserDefaults.standard.set(value, forKey: "apiBaseURL")
    }

    func register(fullName: String, phone: String, password: String) async {
        await perform { model in
            _ = try await model.client.request(
                path: "/v1/auth/register",
                method: "POST",
                body: RegisterRequest(fullName: fullName, phone: phone, password: password, timezone: TimeZone.current.identifier)
            ) as RegisterResponse
            model.alertMessage = "Account created. Send a signup OTP next."
        }
    }

    func sendSignupOTP(phone: String) async {
        await perform { model in
            _ = try await model.client.request(path: "/v1/auth/verify-phone/send", method: "POST", body: OTPSendRequest(phone: phone, purpose: "SIGNUP_VERIFY")) as EmptyResponse
            model.alertMessage = "Signup OTP requested."
        }
    }

    func verifySignupOTP(phone: String, code: String) async {
        await perform { model in
            _ = try await model.client.request(path: "/v1/auth/verify-phone/check", method: "POST", body: OTPCheckRequest(phone: phone, code: code)) as EmptyResponse
            model.alertMessage = "Phone verified. You can now log in."
        }
    }

    func login(phone: String, password: String) async {
        await perform { model in
            let response: LoginResponse = try await model.client.request(path: "/v1/auth/login", method: "POST", body: LoginRequest(phone: phone, password: password))
            model.challengeID = response.challengeId
            model.alertMessage = "Login started. Send MFA OTP next."
        }
    }

    func sendMFA() async {
        guard !challengeID.isEmpty else {
            alertMessage = "Login challenge ID is missing."
            return
        }

        await perform { model in
            _ = try await model.client.request(path: "/v1/auth/login/mfa/send", method: "POST", body: ChallengeRequest(challengeId: model.challengeID)) as EmptyResponse
            model.alertMessage = "MFA OTP requested."
        }
    }

    func verifyMFA(code: String) async {
        guard !challengeID.isEmpty else {
            alertMessage = "Login challenge ID is missing."
            return
        }

        await perform { model in
            let deviceFingerprint = UIDevice.current.identifierForVendor?.uuidString ?? UUID().uuidString
            let response: VerifyMFAResponse = try await model.client.request(
                path: "/v1/auth/login/mfa/verify",
                method: "POST",
                body: VerifyMFARequest(
                    challengeId: model.challengeID,
                    code: code,
                    trustDevice: true,
                    deviceFingerprint: deviceFingerprint,
                    deviceName: UIDevice.current.name
                )
            )

            let newSession = Session(accessToken: response.accessToken, refreshToken: response.refreshToken, deviceFingerprint: deviceFingerprint)
            model.persist(session: newSession)
            model.challengeID = ""
            await model.refreshAuthenticatedData()
        }
    }

    func loadFeed() async {
        await perform { model in
            let response: FeedResponse = try await model.withAuthorizedSession { session in
                try await model.client.request(path: "/v1/prayers/feed?limit=25&offset=0", token: session.accessToken)
            }
            model.feed = response
        }
    }

    @discardableResult
    func createPrayer(title: String, note: String, visibility: String, shareAnonymous: Bool) async -> String? {
        await perform { model in
            let response: CreatePrayerResponse = try await model.withAuthorizedSession { session in
                try await model.client.request(
                    path: "/v1/prayers/",
                    method: "POST",
                    token: session.accessToken,
                    body: CreatePrayerRequest(
                        title: title,
                        note: note.isEmpty ? nil : note,
                        visibility: visibility,
                        shareAnonymous: shareAnonymous,
                        groupIds: nil
                    )
                )
            }
            model.lastCreatedPrayerId = response.id
            model.alertMessage = "Prayer created. You can add an attachment from My Prayers."
            await model.refreshAuthenticatedData()
            return response.id
        }
    }

    func pray(for prayerID: String) async {
        await perform { model in
            let identity = model.me?.defaultPrayIdentity ?? "NAMED"
            _ = try await model.withAuthorizedSession { session in
                try await model.client.request(
                    path: "/v1/prayers/\(prayerID)/pray",
                    method: "POST",
                    token: session.accessToken,
                    body: PrayRequest(identity: identity)
                ) as PrayResponse
            }
            await model.refreshAuthenticatedData()
        }
    }

    func hidePrayer(_ prayerID: String) async {
        await perform { model in
            _ = try await model.withAuthorizedSession { session in
                try await model.client.request(
                    path: "/v1/prayers/\(prayerID)/hide",
                    method: "POST",
                    token: session.accessToken
                ) as EmptyResponse
            }
            await model.refreshAuthenticatedData()
        }
    }

    func markPrayerAnswered(_ prayerID: String) async {
        await perform { model in
            _ = try await model.withAuthorizedSession { session in
                try await model.client.request(
                    path: "/v1/prayers/\(prayerID)/status",
                    method: "POST",
                    token: session.accessToken,
                    body: PrayerStatusRequest(status: "ANSWERED")
                ) as PrayerStatusResponse
            }
            await model.refreshAuthenticatedData()
        }
    }

    func loadProfile() async {
        await perform { model in
            let response: MeResponse = try await model.withAuthorizedSession { session in
                try await model.client.request(path: "/v1/me", token: session.accessToken)
            }
            model.me = response
        }
    }

    func loadNotifications() async {
        await perform { model in
            let response: NotificationListResponse = try await model.withAuthorizedSession { session in
                try await model.client.request(path: "/v1/notifications?limit=25&offset=0", token: session.accessToken)
            }
            model.notifications = response.items
        }
    }

    func updatePreferences(
        requestNoticeFrequency: String,
        requestNoticeTimeLocal: String?,
        requestNoticeChannels: [String],
        activityNoticeFrequency: String,
        activityNoticeTimeLocal: String?,
        activityNoticeChannels: [String]
    ) async {
        await perform { model in
            let response: MeResponse = try await model.withAuthorizedSession { session in
                try await model.client.request(
                    path: "/v1/me/preferences",
                    method: "PATCH",
                    token: session.accessToken,
                    body: UpdatePreferencesRequest(
                        requestNoticeFrequency: requestNoticeFrequency,
                        requestNoticeTimeLocal: requestNoticeFrequency == "DAILY_DIGEST" ? requestNoticeTimeLocal : nil,
                        requestNoticeChannels: requestNoticeChannels,
                        activityNoticeFrequency: activityNoticeFrequency,
                        activityNoticeTimeLocal: activityNoticeFrequency == "DAILY_DIGEST" ? activityNoticeTimeLocal : nil,
                        activityNoticeChannels: activityNoticeChannels,
                        timezone: TimeZone.current.identifier
                    )
                )
            }
            model.me = response
            model.alertMessage = "Preferences saved."
        }
    }

    func uploadAttachment(prayerID: String, filename: String, mimeType: String, data: Data) async {
        await perform { model in
            let committed: PrayerAttachment = try await model.withAuthorizedSession { session in
                let presign: AttachmentPresignResponse = try await model.client.request(
                    path: "/v1/prayers/\(prayerID)/attachments/presign",
                    method: "POST",
                    token: session.accessToken,
                    body: AttachmentPresignRequest(
                        filename: filename,
                        mimeType: mimeType,
                        sizeBytes: data.count
                    )
                )

                try await model.client.upload(data: data, to: presign.uploadUrl, mimeType: mimeType)

                return try await model.client.request(
                    path: "/v1/prayers/\(prayerID)/attachments/commit",
                    method: "POST",
                    token: session.accessToken,
                    body: AttachmentCommitRequest(
                        storageKey: presign.storageKey,
                        originalFilename: filename,
                        mimeType: mimeType,
                        sizeBytes: data.count
                    )
                )
            }

            model.alertMessage = "Attachment uploaded: \(committed.originalFilename)"
            await model.refreshAuthenticatedData()
        }
    }

    func logout() async {
        guard let session else { return }
        await perform { model in
            do {
                _ = try await model.client.request(
                    path: "/v1/auth/logout",
                    method: "POST",
                    body: LogoutRequest(refreshToken: session.refreshToken)
                ) as EmptyResponse
            } catch {
                // Clear the local session even if the remote token is already invalid.
            }
            model.clearSession()
        }
    }

    func refreshAuthenticatedData() async {
        await loadProfile()
        await loadFeed()
        await loadNotifications()
    }

    func clearAlert() {
        alertMessage = nil
    }

    private var client: APIClient {
        APIClient(baseURL: apiBaseURL)
    }

    private func persist(session: Session) {
        self.session = session
        if let data = try? JSONEncoder().encode(session) {
            UserDefaults.standard.set(data, forKey: sessionKey)
        }
    }

    private func clearSession() {
        session = nil
        me = nil
        feed = nil
        notifications = []
        challengeID = ""
        lastCreatedPrayerId = nil
        UserDefaults.standard.removeObject(forKey: sessionKey)
    }

    private func refreshSession() async throws -> Session {
        guard let current = session else {
            throw APIClientError.api(code: "NOT_AUTHENTICATED", message: "Please sign in.", statusCode: 401)
        }

        do {
            let response: RefreshSessionResponse = try await client.request(
                path: "/v1/auth/refresh",
                method: "POST",
                body: RefreshRequest(refreshToken: current.refreshToken, deviceFingerprint: current.deviceFingerprint)
            )

            let renewed = Session(
                accessToken: response.accessToken,
                refreshToken: response.refreshToken,
                deviceFingerprint: current.deviceFingerprint
            )
            persist(session: renewed)
            return renewed
        } catch {
            clearSession()
            throw APIClientError.api(code: "SESSION_EXPIRED", message: "Your session expired. Please sign in again.", statusCode: 401)
        }
    }

    private func withAuthorizedSession<T>(_ operation: (Session) async throws -> T) async throws -> T {
        guard let current = session else {
            throw APIClientError.api(code: "NOT_AUTHENTICATED", message: "Please sign in.", statusCode: 401)
        }

        do {
            return try await operation(current)
        } catch let error as APIClientError where error.isUnauthorized {
            let renewed = try await refreshSession()
            return try await operation(renewed)
        }
    }

    private func perform<T>(_ operation: @escaping (AppModel) async throws -> T) async -> T? {
        isBusy = true
        defer { isBusy = false }

        do {
            return try await operation(self)
        } catch {
            alertMessage = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            return nil
        }
    }
}

struct EmptyResponse: Decodable {}

private struct RegisterRequest: Encodable {
    let fullName: String
    let phone: String
    let password: String
    let timezone: String
}

private struct OTPSendRequest: Encodable {
    let phone: String
    let purpose: String
}

private struct OTPCheckRequest: Encodable {
    let phone: String
    let code: String
}

private struct LoginRequest: Encodable {
    let phone: String
    let password: String
}

private struct ChallengeRequest: Encodable {
    let challengeId: String
}

private struct VerifyMFARequest: Encodable {
    let challengeId: String
    let code: String
    let trustDevice: Bool
    let deviceFingerprint: String
    let deviceName: String
}

private struct RefreshRequest: Encodable {
    let refreshToken: String
    let deviceFingerprint: String
}

private struct CreatePrayerRequest: Encodable {
    let title: String
    let note: String?
    let visibility: String
    let shareAnonymous: Bool
    let groupIds: [String]?
}

private struct PrayRequest: Encodable {
    let identity: String
}

private struct PrayerStatusRequest: Encodable {
    let status: String
}

private struct UpdatePreferencesRequest: Encodable {
    let requestNoticeFrequency: String
    let requestNoticeTimeLocal: String?
    let requestNoticeChannels: [String]
    let activityNoticeFrequency: String
    let activityNoticeTimeLocal: String?
    let activityNoticeChannels: [String]
    let timezone: String
}

private struct AttachmentPresignRequest: Encodable {
    let filename: String
    let mimeType: String
    let sizeBytes: Int
}

private struct AttachmentCommitRequest: Encodable {
    let storageKey: String
    let originalFilename: String
    let mimeType: String
    let sizeBytes: Int
}

private struct LogoutRequest: Encodable {
    let refreshToken: String
}
