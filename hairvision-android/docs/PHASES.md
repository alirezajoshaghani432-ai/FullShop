# Execution Plan — Phases & Status

## Phase 1 — Architecture, brand, navigation, auth, home — ✅ delivered (this repo)
- [x] Clean Architecture (domain / data / ui) + Hilt DI + MVVM + Coroutines/Flow
- [x] Material 3 design system: brand palette (Deep Violet / Lavender / Warm Pink), light+dark, typography, reusable components, loading/empty/error/success states
- [x] Navigation graph for every screen + bottom bar
- [x] Splash (system SplashScreen API) + 4-page onboarding
- [x] Auth screens with validation, secure token storage (EncryptedSharedPreferences), refresh flow
- [x] Home dashboard consuming remote CMS config (banners, section order)

## Phase 2 — AI Studio core — ✅ structure delivered, ⏳ verification pending
- [x] Photo picker (Photo Picker API), on-device validation (format/size/dimensions)
- [x] Style + hair-color selection (catalog from backend)
- [x] Credit gating (CreditCalculator, unit-tested)
- [ ] Face-visibility guidance overlay (MediaPipe on-device) — Phase 3
- [ ] Crop/rotate editor step — Phase 3

## Phase 3 — Real AI generation — ⏳ requires backend configuration
- [x] Generation job lifecycle (queued→processing→succeeded/failed) + polling + cancel
- [x] Before/after compare screen (slider + pinch-zoom); download/share stubbed
- [ ] Live end-to-end run against a configured provider (backend-side keys)
- [ ] Duplicate-request protection on the network layer (idempotency keys)
- [ ] Media-store save + share sheet

## Phase 4 — Discovery & gallery — ✅ delivered
- [x] Explore: paged grid, search, filters, favorites
- [x] My Creations gallery + delete
- [x] Profile: theme switching, sign-out, legal links

## Phase 5 — Monetization, i18n, security hardening — ⏳ pending
- [ ] Google Play Billing (server-side verification; client shows honest pending state)
- [ ] FCM notifications + deep links
- [ ] Locales: fa, ar, fr, de, es, pt, tr, ru (RTL enabled already)
- [ ] Crash reporting + analytics (provider choice)
- [ ] MFA (backend-driven), retention-policy UX polish

## Phase 6 — QA & release — ⏳ pending
- [x] Unit tests for pure logic (credits, photo validation)
- [ ] UI tests (Compose testing): onboarding, login, home, studio, compare, profile
- [ ] Integration tests against a staging backend
- [ ] Device matrix runs, dark/RTL verification, poor-network drills
- [ ] Store assets: screenshots, feature graphic, data-safety form, privacy policy URLs
- [ ] Release signing via keystore.properties (never committed)

**Rule honored:** nothing reports success that was not verified. Every not-yet-integrated feature is marked pending, in code and here.
