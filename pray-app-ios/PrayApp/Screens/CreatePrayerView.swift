import SwiftUI

struct CreatePrayerView: View {
    @EnvironmentObject private var appModel: AppModel
    @State private var title = ""
    @State private var note = ""
    @State private var visibility = "SHARED_ALL"
    @State private var shareAnonymous = false

    private let visibilities = ["PRIVATE", "SHARED_ALL"]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Share A Prayer")
                            .font(.system(size: 30, weight: .bold, design: .rounded))
                        Text("Capture what matters in a clear, gentle way. You can add attachments after the prayer is created.")
                            .foregroundStyle(.secondary)
                    }

                    VStack(alignment: .leading, spacing: 16) {
                        TextField("Short title", text: $title)
                            .textFieldStyle(.roundedBorder)

                        VStack(alignment: .leading, spacing: 8) {
                            Text("Details")
                                .font(.headline)
                            TextField("What would you like people to know?", text: $note, axis: .vertical)
                                .lineLimit(5...9)
                                .textFieldStyle(.roundedBorder)
                        }

                        Picker("Visibility", selection: $visibility) {
                            ForEach(visibilities, id: \.self) { option in
                                Text(label(for: option)).tag(option)
                            }
                        }
                        .pickerStyle(.segmented)

                        Toggle("Share anonymously", isOn: $shareAnonymous)

                        Text("Group-only sharing is available in the backend, but this first iPhone client is focusing on private and community-wide requests.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    .padding(20)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 24, style: .continuous))

                    Button("Create Prayer") {
                        Task {
                            let created = await appModel.createPrayer(
                                title: title,
                                note: note,
                                visibility: visibility,
                                shareAnonymous: shareAnonymous
                            )
                            if created != nil {
                                title = ""
                                note = ""
                                visibility = "SHARED_ALL"
                                shareAnonymous = false
                            }
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                .padding()
            }
            .navigationTitle("Create")
        }
    }

    private func label(for visibility: String) -> String {
        switch visibility {
        case "PRIVATE":
            return "Private"
        default:
            return "Shared"
        }
    }
}
