import Foundation

struct Session: Codable {
    let accessToken: String
    let refreshToken: String
    let deviceFingerprint: String
}

struct APIErrorEnvelope: Decodable {
    let error: APIErrorBody
}

struct APIErrorBody: Decodable {
    let code: String
    let message: String
}

struct APIDataEnvelope<T: Decodable>: Decodable {
    let data: T
}

struct RegisterResponse: Decodable {
    let verificationRequired: Bool
}

struct LoginResponse: Decodable {
    let mfaRequired: Bool
    let challengeId: String
}

struct VerifyMFAResponse: Decodable {
    let accessToken: String
    let refreshToken: String
    let expiresIn: String
}

struct RefreshSessionResponse: Decodable {
    let accessToken: String
    let refreshToken: String
    let expiresIn: String
}

struct FeedResponse: Decodable {
    let myPrayers: [PrayerSummary]
    let sharedPrayers: [PrayerSummary]
}

struct PrayerSummary: Decodable, Identifiable {
    let id: String
    let ownerUserId: String
    let ownerName: String?
    let title: String
    let visibility: String
    let status: String
    let createdAt: String
    let prayerCount: Int?
}

struct PrayerStatusResponse: Decodable {
    let prayerId: String
    let status: String
    let statusChangedAt: String
}

struct CreatePrayerResponse: Decodable {
    let id: String
    let ownerUserId: String
    let title: String
    let note: String?
    let visibility: String
    let shareAnonymous: Bool
    let status: String
    let createdAt: String
    let prayerCount: Int?
}

struct PrayResponse: Decodable {
    let prayerId: String
    let prayerCount: Int
}

struct MeResponse: Decodable {
    let id: String
    let fullName: String
    let phone: String
    let isPhoneVerified: Bool
    let isAdmin: Bool
    let accountStatus: String
    let defaultPrayIdentity: String
    let immutableFields: [String]
    let preferences: NotificationPreferences
}

struct NotificationPreferences: Decodable {
    let requestNoticeFrequency: String
    let requestNoticeTimeLocal: String?
    let requestNoticeChannels: [String]
    let activityNoticeFrequency: String
    let activityNoticeTimeLocal: String?
    let activityNoticeChannels: [String]
    let timezone: String
}

struct UpdatePreferencesResponse: Decodable {
    let preferences: NotificationPreferences
}

struct NotificationListResponse: Decodable {
    let items: [AppNotification]
}

struct AppNotification: Decodable, Identifiable {
    let id: String
    let channel: String
    let status: String
    let message: String
    let createdAt: String
}

struct AttachmentPresignResponse: Decodable {
    let uploadUrl: String
    let storageKey: String
    let expiresInSeconds: Int
    let maxSizeBytes: Int
}

struct PrayerAttachment: Decodable, Identifiable {
    let id: String
    let prayerId: String
    let storageKey: String
    let originalFilename: String
    let mimeType: String
    let sizeBytes: Int
    let uploadedByUserId: String
    let createdAt: String
}

struct DeleteAttachmentResponse: Decodable {
    let deleted: Bool
}
