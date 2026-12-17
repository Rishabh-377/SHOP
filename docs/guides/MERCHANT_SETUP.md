# Merchant storefront setup

Start an isolated demo with `npm run demo`, then open [Storefront studio](http://127.0.0.1:3100/admin/settings/branding). Use the [demo guide](DEMO_GUIDE.md) for protected local staff provisioning. On an independent merchant installation, a staff operator needs the `settings.write` permission and a verified authenticator for public changes.

1. Enter the store name, tagline, description and checkout-independent contact information. Confirm brand identity with the merchant before publishing.
2. Upload the logo, favicon and editorial photographs under **Library**, then select them in the relevant fields. Supply images you have permission to publish.
3. Set the palette, typography and optional decorative motion. Save the draft to continue in a later session.
4. Edit homepage content, feature collections, navigation and footer. Keep shopping, account and support destinations easy to find.
5. Review shipping, returns, privacy and terms with the business owner. Confirm the copy matches the merchant’s actual practices. Policy text does not change operational eligibility.
6. Check the desktop, mobile and reduced-motion previews. Scroll through the full homepage. Review product, cart, checkout and account pages separately in the isolated demo.
7. Publish with your current password and authenticator. Verify the public storefront in a fresh browser window. Use revision history and fresh MFA to restore an earlier published profile. Reset uses the approved fallback and preserves recovery history.
8. Export the portable JSON profile for reuse. Save original image files privately for transferring to another installation. Import produces a draft; attach any missing images before publishing.

For an independent install, provision a separate database and backups, configure the trusted HTTPS origin, keep payment and mail credentials scoped to that merchant, and test callbacks and recovery links against that origin. Configure DNS and TLS through the owner’s approved process. Review the [deployment runbook](DEPLOYMENT.md) and applicable payment release gates before opening the store to customers.


Use **Reclaim an unused image** to remove a single never-published image. Save or export any edits first, because the check uses persisted draft content. The form requires your password and authenticator. Assets in any saved draft or revision and previously published media are retained. Reload the editor after removing an image or applying a publication or restore.
