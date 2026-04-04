import SwiftUI

struct ContentView: View {
    @EnvironmentObject private var appModel: AppModel

    var body: some View {
        Group {
            if appModel.session == nil {
                AuthView()
            } else {
                TabView {
                    FeedView()
                        .tabItem {
                            Label("Feed", systemImage: "list.bullet.rectangle")
                        }

                    CreatePrayerView()
                        .tabItem {
                            Label("Create", systemImage: "plus.bubble")
                        }

                    ProfileView()
                        .tabItem {
                            Label("Profile", systemImage: "person.crop.circle")
                        }
                }
            }
        }
        .task {
            await appModel.bootstrap()
        }
        .overlay(alignment: .center) {
            if appModel.isBusy {
                ZStack {
                    Color.black.opacity(0.12)
                        .ignoresSafeArea()
                    ProgressView("Working...")
                        .padding(20)
                        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                }
            }
        }
        .alert("Pray App", isPresented: alertBinding, actions: {
            Button("OK") {
                appModel.clearAlert()
            }
        }, message: {
            Text(appModel.alertMessage ?? "")
        })
    }

    private var alertBinding: Binding<Bool> {
        Binding(
            get: { appModel.alertMessage != nil },
            set: { newValue in
                if !newValue {
                    appModel.clearAlert()
                }
            }
        )
    }
}
