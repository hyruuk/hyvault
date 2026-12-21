import SwiftUI
import WidgetKit

@main
struct HyvaultApp: App {
    var body: some Scene {
        WindowGroup { Setup() }
    }
}

private struct Setup: View {
    @State private var id = ""
    @State private var secret = ""
    @State private var status = ""
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Widget only · " + (Vault.site.host ?? "")) {
                    TextField("Client ID", text: $id).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Client secret", text: $secret)
                    Button("Check and save") {
                        busy = true
                        Task {
                            defer { secret = ""; busy = false }
                            let token = Vault.Token(id: id, secret: secret)
                            do {
                                _ = try await Vault.load(token)
                                try Vault.change(token)
                                WidgetCenter.shared.reloadTimelines(ofKind: Vault.kind)
                                status = "Connected. Add hyvault Today to your Home Screen."
                            } catch { status = "Check your hostname, service token and shared keychain group." }
                        }
                    }.disabled(id.isEmpty || secret.isEmpty)
                    Button("Refresh widget") { WidgetCenter.shared.reloadTimelines(ofKind: Vault.kind) }
                    Button("Disconnect", role: .destructive) {
                        do {
                            try Vault.change(nil)
                            id = ""; secret = ""
                            WidgetCenter.shared.reloadTimelines(ofKind: Vault.kind)
                            status = "Credential removed. Remove the widget to clear its visible snapshot."
                        } catch { status = "Could not remove the credential." }
                    }
                }
                Text(status)
                Link("Open dashboard", destination: Vault.site)
            }.disabled(busy).navigationTitle("hyvault")
        }
    }
}
