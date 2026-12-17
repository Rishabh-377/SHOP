# Demo image sources

All 56 synthetic catalog images, the editorial hero and the unavailable-image placeholder are original SHOP vector artwork. The editable drawings are in `scripts/demo-illustrations.cjs` and `scripts/render-demo-illustrations.cjs`. Run `node scripts/render-demo-illustrations.cjs` to render the local WebP files. The seven INR demo products reuse their corresponding catalog illustrations.

Issue #36 identified missing provenance for the earlier artwork. The eight catalog files `hoodie`, `headphones`, `backpack`, `vase`, `kettle`, `stand`, `mat` and `umbrella`, together with `hero` and `image-unavailable`, have been replaced in the current tree. Previous versions remain in Git history and have unverified provenance. Do not reuse those versions for distribution. Earlier visual evidence containing them is available in the historical commit `0a9733d`.

The DM Sans font is supplied by the locked `@fontsource-variable/dm-sans` package under its included SIL Open Font License. Merchant-uploaded assets remain subject to the merchant's rights and the existing upload validation. Demo provisioning does not overwrite merchant-owned product records.
