import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

struct FeedView: View {
    @EnvironmentObject private var appModel: AppModel
    @State private var selectedPrayer: PrayerSummary?
    @State private var selectedPhotoItem: PhotosPickerItem?
    @State private var isImportingDocument = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    summaryHeader

                    if let feed = appModel.feed {
                        if !feed.myPrayers.isEmpty {
                            prayerSection(title: "My Prayers", subtitle: "Requests you can manage and update.", prayers: feed.myPrayers)
                        }

                        if !feed.sharedPrayers.isEmpty {
                            prayerSection(title: "Shared With Me", subtitle: "Requests from the wider community.", prayers: feed.sharedPrayers)
                        }

                        if feed.myPrayers.isEmpty && feed.sharedPrayers.isEmpty {
                            emptyState
                        }
                    } else {
                        emptyState
                    }

                    if !appModel.notifications.isEmpty {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Recent Notifications")
                                .font(.headline)

                            ForEach(appModel.notifications.prefix(5)) { item in
                                VStack(alignment: .leading, spacing: 6) {
                                    Text(item.message)
                                    Text("\(item.channel) • \(item.status)")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                .padding(14)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                            }
                        }
                    }
                }
                .padding()
            }
            .navigationTitle("Feed")
            .toolbar {
                Button("Refresh") {
                    Task { await appModel.refreshAuthenticatedData() }
                }
            }
            .sheet(item: $selectedPrayer) { prayer in
                PrayerDetailSheet(
                    prayer: prayer,
                    isMine: prayer.ownerUserId == appModel.me?.id,
                    defaultPrayIdentity: appModel.me?.defaultPrayIdentity ?? "NAMED",
                    onPray: {
                        Task { await appModel.pray(for: prayer.id) }
                    },
                    onHide: {
                        Task {
                            await appModel.hidePrayer(prayer.id)
                            selectedPrayer = nil
                        }
                    },
                    onMarkAnswered: {
                        Task {
                            await appModel.markPrayerAnswered(prayer.id)
                            selectedPrayer = nil
                        }
                    },
                    onPickPhoto: {
                        selectedPrayer = prayer
                    },
                    onPickDocument: {
                        selectedPrayer = prayer
                        isImportingDocument = true
                    },
                    photoPicker: {
                        PhotosPicker(selection: $selectedPhotoItem, matching: .images) {
                            Label("Add Photo", systemImage: "photo")
                        }
                        .buttonStyle(.bordered)
                    }
                )
                .presentationDetents([.medium, .large])
            }
            .fileImporter(
                isPresented: $isImportingDocument,
                allowedContentTypes: [.pdf],
                allowsMultipleSelection: false
            ) { result in
                switch result {
                case let .success(urls):
                    guard let url = urls.first, let prayer = selectedPrayer else { return }
                    Task {
                        await uploadDocument(from: url, for: prayer)
                    }
                case .failure:
                    break
                }
            }
            .onChange(of: selectedPhotoItem) { _, newValue in
                guard let item = newValue, let prayer = selectedPrayer else { return }
                Task {
                    await uploadPhoto(item: item, for: prayer)
                }
            }
        }
    }

    private var summaryHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Prayer Feed")
                .font(.system(size: 30, weight: .bold, design: .rounded))
            Text("Stay close to the requests you’ve shared and the ones entrusted to you.")
                .foregroundStyle(.secondary)

            HStack {
                statPill(title: "Mine", value: "\(appModel.feed?.myPrayers.count ?? 0)")
                statPill(title: "Shared", value: "\(appModel.feed?.sharedPrayers.count ?? 0)")
                statPill(title: "Alerts", value: "\(appModel.notifications.count)")
            }
        }
    }

    private func statPill(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value)
                .font(.headline)
            Text(title)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(Color(.secondarySystemBackground), in: Capsule())
    }

    private func prayerSection(title: String, subtitle: String, prayers: [PrayerSummary]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title)
                .font(.headline)
            Text(subtitle)
                .font(.footnote)
                .foregroundStyle(.secondary)

            ForEach(prayers) { prayer in
                Button {
                    selectedPrayer = prayer
                } label: {
                    PrayerCard(prayer: prayer, isMine: prayer.ownerUserId == appModel.me?.id)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var emptyState: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Nothing here yet")
                .font(.headline)
            Text("Create your first prayer or refresh after signing in to pull down the latest feed.")
                .foregroundStyle(.secondary)
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private func uploadPhoto(item: PhotosPickerItem, for prayer: PrayerSummary) async {
        defer { selectedPhotoItem = nil }
        guard let data = try? await item.loadTransferable(type: Data.self), !data.isEmpty else { return }
        await appModel.uploadAttachment(prayerID: prayer.id, filename: "photo-\(UUID().uuidString).jpg", mimeType: "image/jpeg", data: data)
    }

    private func uploadDocument(from url: URL, for prayer: PrayerSummary) async {
        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                url.stopAccessingSecurityScopedResource()
            }
        }

        guard let data = try? Data(contentsOf: url), !data.isEmpty else { return }
        await appModel.uploadAttachment(
            prayerID: prayer.id,
            filename: url.lastPathComponent.isEmpty ? "attachment.pdf" : url.lastPathComponent,
            mimeType: "application/pdf",
            data: data
        )
    }
}

private struct PrayerCard: View {
    let prayer: PrayerSummary
    let isMine: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(prayer.title)
                        .font(.headline)
                        .foregroundStyle(.primary)
                    Text(isMine ? "Your prayer" : (prayer.ownerName ?? "Shared prayer"))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Text(prayer.status.replacingOccurrences(of: "_", with: " "))
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(statusColor.opacity(0.14), in: Capsule())
                    .foregroundStyle(statusColor)
            }

            HStack {
                Label(prayer.visibility.replacingOccurrences(of: "_", with: " "), systemImage: isMine ? "person.crop.circle.fill" : "person.2.fill")
                Spacer()
                if let count = prayer.prayerCount {
                    Label("\(count)", systemImage: "hands.sparkles.fill")
                }
            }
            .font(.caption)
            .foregroundStyle(.secondary)
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private var statusColor: Color {
        switch prayer.status {
        case "ACTIVE":
            return .green
        case "ANSWERED":
            return .blue
        default:
            return .secondary
        }
    }
}

private struct PrayerDetailSheet<PhotoPickerLabel: View>: View {
    let prayer: PrayerSummary
    let isMine: Bool
    let defaultPrayIdentity: String
    let onPray: () -> Void
    let onHide: () -> Void
    let onMarkAnswered: () -> Void
    let onPickPhoto: () -> Void
    let onPickDocument: () -> Void
    @ViewBuilder let photoPicker: () -> PhotoPickerLabel

    var body: some View {
        NavigationStack {
            List {
                Section("Prayer") {
                    Text(prayer.title)
                        .font(.headline)
                    LabeledContent("Visibility", value: prayer.visibility.replacingOccurrences(of: "_", with: " "))
                    LabeledContent("Status", value: prayer.status.replacingOccurrences(of: "_", with: " "))
                    LabeledContent("Pray As", value: defaultPrayIdentity.replacingOccurrences(of: "_", with: " "))
                    if let count = prayer.prayerCount {
                        LabeledContent("Prayer Count", value: "\(count)")
                    }
                }

                Section("Actions") {
                    if !isMine {
                        Button("Pray Now", action: onPray)
                    }

                    Button("Hide From My Feed", role: .destructive, action: onHide)

                    if isMine {
                        Button("Mark Answered", action: onMarkAnswered)
                    }
                }

                if isMine {
                    Section("Attachments") {
                        photoPicker()
                            .simultaneousGesture(TapGesture().onEnded(onPickPhoto))

                        Button("Add PDF") {
                            onPickDocument()
                        }
                    }
                }
            }
            .navigationTitle("Prayer")
        }
    }
}
