import SwiftUI

struct AuthView: View {
    @EnvironmentObject private var appModel: AppModel
    @State private var authMode: AuthMode = .signIn
    @State private var apiBaseURL = ""
    @State private var fullName = ""
    @State private var phone = ""
    @State private var password = ""
    @State private var signupOTP = ""
    @State private var mfaOTP = ""
    @State private var showConnectionSettings = false

    var body: some View {
        NavigationStack {
            ZStack {
                LinearGradient(
                    colors: [Color.orange.opacity(0.22), Color.blue.opacity(0.14), Color.white],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
                .ignoresSafeArea()

                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Pray")
                                .font(.system(size: 38, weight: .bold, design: .rounded))
                            Text("A calm, native iPhone client for prayer requests, encouragement, and gentle follow-up.")
                                .foregroundStyle(.secondary)
                        }

                        Picker("Mode", selection: $authMode) {
                            ForEach(AuthMode.allCases) { mode in
                                Text(mode.rawValue).tag(mode)
                            }
                        }
                        .pickerStyle(.segmented)

                        VStack(alignment: .leading, spacing: 16) {
                            phoneField
                            passwordField

                            if authMode == .signUp {
                                TextField("Full Name", text: $fullName)
                                    .textFieldStyle(.roundedBorder)
                                verificationCard
                            } else {
                                mfaCard
                            }
                        }
                        .padding(20)
                        .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 24, style: .continuous))

                        DisclosureGroup("Connection Settings", isExpanded: $showConnectionSettings) {
                            VStack(alignment: .leading, spacing: 12) {
                                TextField("API Base URL", text: $apiBaseURL)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                                    .keyboardType(.URL)
                                    .textFieldStyle(.roundedBorder)

                                Button("Save API URL") {
                                    appModel.setAPIBaseURL(apiBaseURL.trimmingCharacters(in: .whitespacesAndNewlines))
                                }
                                .buttonStyle(.bordered)

                                Text("Current target: \(appModel.apiBaseURL)")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                            }
                            .padding(.top, 8)
                        }
                        .padding(18)
                        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))

                        if !appModel.challengeID.isEmpty {
                            Label("Login challenge is active. Send and verify the MFA code to finish signing in.", systemImage: "lock.shield")
                                .font(.footnote)
                                .padding(14)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color.blue.opacity(0.1), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        }
                    }
                    .padding()
                }
            }
            .navigationTitle("Sign In")
            .onAppear {
                apiBaseURL = appModel.apiBaseURL
            }
        }
    }

    private var phoneField: some View {
        TextField("Phone (+1...)", text: $phone)
            .textInputAutocapitalization(.never)
            .keyboardType(.phonePad)
            .textFieldStyle(.roundedBorder)
    }

    private var passwordField: some View {
        SecureField("Password", text: $password)
            .textFieldStyle(.roundedBorder)
    }

    private var verificationCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Verify your phone")
                .font(.headline)
            Text("Create the account first, then request and confirm your signup code.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            TextField("Signup OTP", text: $signupOTP)
                .keyboardType(.numberPad)
                .textFieldStyle(.roundedBorder)

            Button("Create Account") {
                Task { await appModel.register(fullName: fullName, phone: phone, password: password) }
            }
            .buttonStyle(.borderedProminent)
            .disabled(fullName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || phone.isEmpty || password.isEmpty)

            HStack {
                Button("Send Signup Code") {
                    Task { await appModel.sendSignupOTP(phone: phone) }
                }

                Button("Verify Code") {
                    Task { await appModel.verifySignupOTP(phone: phone, code: signupOTP) }
                }
                .disabled(signupOTP.isEmpty)
            }
            .buttonStyle(.bordered)
        }
    }

    private var mfaCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Finish sign in")
                .font(.headline)
            Text("Start login, then send and verify the one-time MFA code.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            TextField("MFA OTP", text: $mfaOTP)
                .keyboardType(.numberPad)
                .textFieldStyle(.roundedBorder)

            Button("Start Login") {
                Task { await appModel.login(phone: phone, password: password) }
            }
            .buttonStyle(.borderedProminent)
            .disabled(phone.isEmpty || password.isEmpty)

            HStack {
                Button("Send MFA Code") {
                    Task { await appModel.sendMFA() }
                }

                Button("Verify MFA") {
                    Task { await appModel.verifyMFA(code: mfaOTP) }
                }
                .disabled(mfaOTP.isEmpty)
            }
            .buttonStyle(.bordered)
        }
    }
}

private enum AuthMode: String, CaseIterable, Identifiable {
    case signIn = "Sign In"
    case signUp = "Create Account"

    var id: String { rawValue }
}
