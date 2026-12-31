# Rider notifications and shift tracking

The rider app requests notification permission when an approved rider selects
**Enable delivery alerts**. The company dispatch desk offers a delivery and the
database queues a notification for that rider. The Edge Function attempts delivery
through Firebase Cloud Messaging. Opening the notification refreshes the rider workspace.

The rider selects **Share shift location** while online. The native location plugin
requests background access and uses native HTTP to report positions. The company
desk refreshes its rider positions while open. Stop sharing or end the shift to
stop the watcher. Browser tracking remains foreground-only.

## Provider setup

1. Create a Firebase project and register Android and iOS apps with the rider ID
   `com.jovick.rider`. Place `google-services.json` in
   `mobile/apps/rider/android/app/` and add `GoogleService-Info.plist` to the
   rider App target in Xcode. Keep environment-specific files out of public builds
   and source control where appropriate.
2. For iOS, enable Push Notifications and the appropriate background capabilities
   in Xcode, configure signing, and upload the APNs key or certificate to Firebase.
3. Enable FCM HTTP v1 and configure a service account for the Firebase project.
   Set `FIREBASE_SERVICE_ACCOUNT_JSON` in the Supabase Edge Function environment
   to the service-account JSON. Never put this value in the app or repository.
4. Apply the pending Supabase migrations in order and deploy the `rider-service`
   function with the updated web release in a staging project first.
5. Run `node mobile/sync-apps.mjs`, install native dependencies on the build
   machines, and build the rider app in Android Studio and Xcode. For iOS, run
   CocoaPods on macOS and verify the target's signing and capabilities.

## Device verification

- Approve a rider, assign a company bike, go online and enable delivery alerts.
- Lock the phone or switch to another app. Offer a delivery from the company desk
  and check that the notification arrives and opens the rider workspace.
- Start location sharing, move outdoors, lock the phone and check the company
  position and its last-reported time. Stop sharing and confirm updates cease.
- Complete pickup and delivery with separate buyer, restaurant, company and rider
  accounts. Repeat on both platforms, including denied permissions and lost connectivity.

Delivery retries are currently triggered by dispatch workspace refreshes or new
assignments. A scheduled worker is still needed for independent retries when the
company desk is closed. Device power settings, permissions, expired sessions and
force-stopping the app can interrupt tracking or notifications. Physical-device
testing is required before launch.
