# Trusted Web Activity preparation

The web app is configured as an installable, offline-first PWA with a landscape standalone manifest. This repository does not include an Android application, package ID, signing key, Digital Asset Links fingerprint, or Play Console configuration.

Before creating or publishing a TWA:

1. Deploy the production PWA over HTTPS at its final origin and verify the manifest, service worker, offline shell, and landscape match flow on physical Android devices.
2. Choose the Android application ID and signing approach. Keep the private signing key outside this repository.
3. Generate the Android project with Bubblewrap or PWABuilder using the production origin and the actual signing certificate.
4. Publish `/.well-known/assetlinks.json` with the exact package name and SHA-256 certificate fingerprint from the release signing key. Do not copy a sample fingerprint into production.
5. Test install, trusted-origin verification, fullscreen behavior, offline reload, updates, and back navigation on a signed internal/closed-track build before release.

The app's SVG icons are browser-installable source artwork. Generate and review required Android/Play Store raster icon sizes through the chosen TWA tool before store submission.
