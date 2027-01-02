# HairVision — Android (Kotlin · Jetpack Compose · Clean Architecture)

Premium AI hairstyle studio for the international market. This is the **Phase 1 + core Phase 2/4 delivery**: complete architecture, design system, navigation, and all major screens wired to a repository layer against the documented backend contract.

## Build

```bash
# Requirements: Android Studio Koala+ (or CLI), JDK 17, Android SDK 35
cd hairvision-android
# First build — Android Studio: File → Open → select this folder, then Run.

# CLI alternative (after installing Gradle 8.9 or running `gradle wrapper`):
gradle wrapper --gradle-version 8.9
./gradlew :app:assembleDebug          # debug build
./gradlew :app:testDebugUnitTest      # unit tests (CreditCalculator, ValidatePhotoUseCase)
./gradlew :app:assembleRelease        # release (needs keystore.properties, see below)
```

### Environment configuration (secrets never enter the repo)

```properties
# gradle.properties (local only) or CI env:
HAIRVISION_API_BASE_URL=https://api.hairvision.app/v1/
HAIRVISION_API_BASE_URL_DEV=https://api.dev.hairvision.app/v1/

# keystore.properties (git-ignored) for release signing:
storeFile=/absolute/path/hairvision-release.jks
storePassword=***
keyAlias=hairvision
keyPassword=***
```

There are **no API keys, tokens or provider credentials in the source tree**. The AI provider is reached only through the backend (`/generations`); keys live server-side.

## Architecture

```
app/src/main/java/com/hairvision/app/
├── core/            design system (M3 theme, components, states), navigation, UiState
├── domain/          models · repository interfaces · use cases (validation, credits)
├── data/            Retrofit API + DTOs, Room cache, DataStore prefs, repository impls
├── ai/              AiTransformationEngine (single swappable provider integration point)
├── di/              Hilt modules (network, database, repositories, AI engine)
└── ui/              splash · onboarding · auth · home · studio · compare · explore
                      creations · profile · subscription (MVVM, Compose)
```

**Delivered screens** (all navigation-connected): Splash, Onboarding (4-page pager), Login / Register / Forgot (validated), Home dashboard (CMS banners + trending/men/women picks), AI Studio (photo pick → on-device validation → style+color selection → generation with live progress → honest success/failure), Before/After compare (slider + zoom), Explore (paged grid, search, gender chips, favorites), My Creations, Profile (theme, sign-out), Subscription (server-controlled plans).

**Verified in-sandbox:** pure logic unit tests are written to run via `gradle test` (credit arithmetic, photo validation). **This source has not been compiled here** — the sandbox has no Android SDK/Gradle toolchain. Expect a normal first-build pass in Android Studio (dependency versions in `gradle/libs.versions.toml` are current stable); fix any minor API drift there before release.

## What is intentionally pending (do not ship as-is)

| Item | Phase | Note |
|---|---|---|
| Real AI generation end-to-end | 3 | Requires backend with a configured provider; app fails honestly until then (`AiNotConfiguredException` path) |
| Google Play Billing | 5 | `SubscriptionRepositoryImpl.acknowledgePendingPurchases` throws; purchase verification is server-side |
| FCM push | 5 | Manifest comment marks the slot; service omitted until backend project exists |
| Media-store save / share sheet | 3 | Buttons present, handlers stubbed with explicit TODO comments |
| Locales (fa, ar, fr, …) | 5 | `values/strings.xml` is the EN baseline; RTL already enabled |
| Crash reporting / analytics | 5 | Choose provider, add SDK, initialize in `HairVisionApp` |
| Face-visibility detection on-device | 3 | Currently server-side; MediaPipe planned |
| MFA, page-builder deep links | 5/6 | Backend + web admin contract covers these |

See `docs/PHASES.md` for the execution plan and `docs/BACKEND-CONTRACT.md` for every endpoint the app expects.
