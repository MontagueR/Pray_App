import SwiftUI

struct ProfileView: View {
    @EnvironmentObject private var appModel: AppModel
    @State private var requestFrequency = "IMMEDIATE"
    @State private var requestTime = "08:00"
    @State private var requestSMS = true
    @State private var requestPush = false
    @State private var activityFrequency = "IMMEDIATE"
    @State private var activityTime = "08:00"
    @State private var activitySMS = true
    @State private var activityPush = false
    @State private var apiBaseURL = ""

    private let frequencies = ["IMMEDIATE", "DAILY_DIGEST", "NEVER"]

    var body: some View {
        NavigationStack {
            Form {
                if let me = appModel.me {
                    Section("Account") {
                        LabeledContent("Name", value: me.fullName)
                        LabeledContent("Phone", value: me.phone)
                        LabeledContent("Status", value: me.accountStatus)
                        LabeledContent("Admin", value: me.isAdmin ? "Yes" : "No")
                        LabeledContent("Phone Verified", value: me.isPhoneVerified ? "Yes" : "No")
                    }

                    Section("Request Notices") {
                        Picker("Frequency", selection: $requestFrequency) {
                            ForEach(frequencies, id: \.self) { option in
                                Text(readable(option)).tag(option)
                            }
                        }

                        if requestFrequency == "DAILY_DIGEST" {
                            TextField("HH:MM", text: $requestTime)
                                .textInputAutocapitalization(.never)
                        }

                        Toggle("SMS", isOn: $requestSMS)
                        Toggle("Push", isOn: $requestPush)
                    }

                    Section("Activity Notices") {
                        Picker("Frequency", selection: $activityFrequency) {
                            ForEach(frequencies, id: \.self) { option in
                                Text(readable(option)).tag(option)
                            }
                        }

                        if activityFrequency == "DAILY_DIGEST" {
                            TextField("HH:MM", text: $activityTime)
                                .textInputAutocapitalization(.never)
                        }

                        Toggle("SMS", isOn: $activitySMS)
                        Toggle("Push", isOn: $activityPush)
                    }

                    Section("App") {
                        TextField("API Base URL", text: $apiBaseURL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)

                        Button("Save Connection") {
                            appModel.setAPIBaseURL(apiBaseURL.trimmingCharacters(in: .whitespacesAndNewlines))
                        }
                    }
                } else {
                    Text("Profile not loaded yet.")
                        .foregroundStyle(.secondary)
                }

                Section("Actions") {
                    Button("Save Preferences") {
                        Task {
                            await appModel.updatePreferences(
                                requestNoticeFrequency: requestFrequency,
                                requestNoticeTimeLocal: requestTime,
                                requestNoticeChannels: selectedChannels(sms: requestSMS, push: requestPush),
                                activityNoticeFrequency: activityFrequency,
                                activityNoticeTimeLocal: activityTime,
                                activityNoticeChannels: selectedChannels(sms: activitySMS, push: activityPush)
                            )
                        }
                    }
                    .disabled(!canSavePreferences)

                    Button("Reload Profile") {
                        Task { await appModel.refreshAuthenticatedData() }
                    }

                    Button("Log Out", role: .destructive) {
                        Task { await appModel.logout() }
                    }
                }
            }
            .navigationTitle("Profile")
            .onAppear {
                syncForm()
            }
            .onChange(of: appModel.me?.id) { _, _ in
                syncForm()
            }
        }
    }

    private var canSavePreferences: Bool {
        !selectedChannels(sms: requestSMS, push: requestPush).isEmpty &&
            !selectedChannels(sms: activitySMS, push: activityPush).isEmpty
    }

    private func syncForm() {
        guard let me = appModel.me else { return }
        apiBaseURL = appModel.apiBaseURL
        requestFrequency = me.preferences.requestNoticeFrequency
        requestTime = me.preferences.requestNoticeTimeLocal ?? "08:00"
        requestSMS = me.preferences.requestNoticeChannels.contains("SMS")
        requestPush = me.preferences.requestNoticeChannels.contains("PUSH")
        activityFrequency = me.preferences.activityNoticeFrequency
        activityTime = me.preferences.activityNoticeTimeLocal ?? "08:00"
        activitySMS = me.preferences.activityNoticeChannels.contains("SMS")
        activityPush = me.preferences.activityNoticeChannels.contains("PUSH")
    }

    private func selectedChannels(sms: Bool, push: Bool) -> [String] {
        var values: [String] = []
        if push {
            values.append("PUSH")
        }
        if sms {
            values.append("SMS")
        }
        return values
    }

    private func readable(_ value: String) -> String {
        value.replacingOccurrences(of: "_", with: " ").capitalized
    }
}
