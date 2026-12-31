# Mobile builds

Three Capacitor projects are in `mobile/apps`. Each has Android and iOS
project files and a provisional application ID. Review the IDs before store
registration.

After installing the dependencies in each project, run
`node mobile/sync-apps.mjs` from the repository root to rebuild the plugin bundle,
copy current web assets and sync the native projects. Android builds require
Android Studio and a JDK.
iOS builds require macOS and Xcode. Store distribution also requires developer
accounts and signing.

The generated projects use the existing Supabase connection. Rider push and
background location are integrated locally and require provider setup and device
testing. See [rider notification setup](../docs/RIDER-NOTIFICATIONS.md). Email
redirects and native payment return links still need device verification. No
app-store packages have been signed or published.
