# hyvault for iPhone · source prototype

This branch contains Swift source for a SwiftUI app and a WidgetKit extension. It has had a syntax check only. There is no signed build or Xcode project yet.

The large Home Screen widget renders one of the ten dashboard illustrations above up to three tasks. The rectangular Lock Screen widget shows the selected count only. A tap opens the companion app, where you can refresh or open the dashboard. Automatic changes use [WidgetKit timelines](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date). This prototype rounds intervals below five minutes up to five. iOS controls delivery. Manual cycling, point hints and live updates are still open work. Long titles can exceed the available space.

## Try it on a Mac

1. Use a test deployment of the [v7 widget endpoint](../app/MOBILE.md). The server accepts one phone credential per deployment. Use a separate deployment if you already use Android. Never put a token in source or build settings.
2. In Xcode create an iOS App with SwiftUI and a Widget Extension without Live Activities or configuration intents. Set both targets to iOS 17 or later, Swift 5 language mode and your signing team. Keep the extension's generated Info.plist and remove the generated Swift entry points and sample views.
3. Add Shared.swift to both targets, HyvaultApp.swift only to the app, and Art.swift and TodayWidget.swift only to the extension. Set Vault.site locally to your HTTPS origin with no path. Keep that change private.
4. Enable Keychain Sharing for both targets. Give both the same group, for example com.example.hyvault.shared. Add the custom String property VaultKeychainGroup to **both** Info.plists. Its value must be the full matching entitlement, for example `$(AppIdentifierPrefix)com.example.hyvault.shared`. Verify that Xcode expands the prefix once.
5. Build the app, enter the widget-only Cloudflare service ID and secret, then tap **Check and save**. Add the large widget and the rectangular accessory. The picker uses fictional data. Compare the first live drawing with the web preview. Check three long titles, rotation, dark and paper themes, airplane mode and a revoked token.

The Keychain item is device-only and readable when unlocked. A fetch while locked may fail. An existing snapshot can remain visible until iOS refreshes it. Disconnect removes the local credential. Remove the widget and revoke the service token in Cloudflare to retire an installation.
