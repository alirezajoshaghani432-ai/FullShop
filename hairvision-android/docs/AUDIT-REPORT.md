# Phase 1 Technical Audit — Findings Registry

> Full analysis, evidence, verification matrix and the Phases 2–12 roadmap live in
> **`HairVision_Phase1_Audit_Report.docx`** (delivered alongside this file).
> This registry is the engineering-facing index. No source files were modified in Phase 1.

**Audit basis:** every Kotlin file read (56 files / 6,360 lines), Gradle + manifest + proguard + resources reviewed, backend contract and web-demo docs cross-checked, template asset parsed programmatically.
**Not verified here (no Android SDK/Gradle in the audit environment):** compilation, unit-test execution, device behavior, backend integration. Phase 2 exit criteria must produce this evidence.

## Headline

1. **The project does not compile** — navigation references a missing `ui.projects.ProjectsScreen` (CR-1).
2. **The architecture is worth preserving** — token security, honest AI pipeline, immutable editor model, 24 unit tests are sound; no rewrite justified.
3. **No production backend exists** — `api.hairvision.app` is undeployed and the web demo speaks a divergent `/api/v1/` contract; contract reconciliation precedes all integration.

41 findings: **6 critical · 12 high · 15 medium · 8 low/notes.**

## Critical (Phase 2 blockers)

| ID | Area | Finding | Evidence |
|---|---|---|---|
| CR-1 | Build | Missing `ui.projects.ProjectsScreen` — build fails | `core/navigation/NavGraphExtensions.kt:86` |
| CR-2 | Session | Splash hardcodes `onboardingSeen=false, hasSession=false`; onboarding `onSeen` is empty → every launch = onboarding + login | `NavGraphExtensions.kt:26-38`, `ui/splash/SplashScreen.kt:32-40` |
| CR-3 | Stability | `retrofit2.HttpException` (402/422/429/500, guest 401) uncaught in generation path → app crash | `ai/AiTransformationEngine.kt:88-92`, `GenerationRepositoryImpl.kt:25-42`, `StudioViewModel.kt:110-135` |
| CR-4 | Data loss | Editor `onBack` fires async `saveNow` then pops immediately; viewModelScope cancel loses last edits | `ui/editor/EditorScreen.kt:196-201` |
| CR-5 | Data loss | `fallbackToDestructiveMigration()` wipes editor projects on future schema bumps | `di/DatabaseModule.kt:23-27` |
| CR-6 | Data loss | Picker URIs lack persistable permission + session-only byte caches → images break after restart; export silently drops missing images | `EditorScreen.kt:132-169,814-821` |

## High severity

| ID | Area | Finding |
|---|---|---|
| HI-1 | Backend | No `GET /me`; session user is memory-only → Profile shows Guest after restart |
| HI-2 | Backend | No deployable backend; Android `/v1/` contract diverges from web demo `/api/v1/` contract |
| HI-3 | Credits | No idempotency key on `POST /generations` → double-charge risk; contract lacks ledger/projects/assets/payments/admin/11 AI tools |
| HI-4 | AI flow | `cancel()` resets UI but never cancels the polling coroutine; late success flips UI to DONE |
| HI-5 | CMS | Remote config not observable/persisted; Home ignores `sectionOrder`, hero, maintenance/force-update → admin publishing is a no-op |
| HI-6 | Performance | Full catalog re-download on every page load and every search keystroke (no debounce, TTL never used) |
| HI-7 | Memory | `ImageCache` decodes full-res then scales (no `inSampleSize`), unbounded ~16 MB/bitmap cache → OOM risk |
| HI-8 | UI | SYSTEM theme maps to light in `MainActivity` |
| HI-9 | i18n | Language setting dead end-to-end; ~fa-only keys missing from EN baseline |
| HI-10 | UI | Profile "Delete account"/"Terms"/"Privacy" are non-clickable; `deleteAccount()` unreachable |
| HI-11 | Features | Creations has no delete/send-to-editor (contradicts PHASES.md); Room history hides failed jobs |
| HI-12 | Compliance | CAMERA permission declared, never used |

## Medium / Low (condensed)

MD-1 pan gesture aborts (`pointerInput` keyed by offsets) · MD-2 slider ticks flood undo stack · MD-3 export dialog lacks try/catch (stuck spinner) · MD-4 EXIF transverse/flip unhandled · MD-5 square image import distorts + no clipping · MD-6 `BitmapUtils.fromUrl` has no timeouts · MD-7 no pre-upload downscale of base64 photo · MD-8 auth loading state always false (no double-submit guard) · MD-9 deleted project resurrected on open · MD-10 Studio retry resets whole flow · MD-11 purchase button says "Save"; prices truncate cents · MD-12 ~40 hardcoded EN strings · MD-13 strict `Status.valueOf` on persisted rows · MD-14 Room `exportSchema=false` · MD-15 onboarding uses launcher icon as art.
LO-1 dead code (`providerProbe`, `freshCount`, unused DTOs) · LO-2 reset swallows errors (by design) · LO-3 favorites network-first · LO-4 compare zoom no pan · LO-5 Explore append errors read as "Nothing found" · LO-6 tight Kotlin daemon heap · LO-7 splash animation no-op · LO-8 tag search scans raw JSON.

## Verified strengths — do not break in remediation

- EncryptedSharedPreferences token store + mutex-guarded refresh rotation + redacted debug logging; no secrets in tree; TLS-only, backup-safe manifest.
- Backend-driven AI job lifecycle with honest failures — no mock engine, no fake progress.
- Immutable `DesignDocument` + gesture-folded undo/redo + debounced autosave + trash/restore + corrupt-safe codec.
- Rotation-aware hit-test/resize math (pure, unit-tested); real MediaStore/FileProvider export (PNG/JPEG, quality, 1×/2×).
- 18 real templates across all 9 categories; shared M3 design system with brand palette; 24 pure-logic unit tests.

## Roadmap summary (details in DOCX §13)

| Phase | Client stage | Focus | Exit criteria |
|---|---|---|---|
| 2 | 2 | P0 Android fixes (CR-1…CR-6, HI-1…HI-12 quick wins) | Debug APK assembles; unit suite green; 15 scenarios on device |
| 3 | 2 | Unified contract + NestJS/PostgreSQL/Redis/BullMQ/S3 foundations | `docker compose up` green; auth+health integration tests pass |
| 4 | 2 | `/me`, projects, assets, signed uploads, staging wiring | Register→upload→project round-trip vs staging |
| 5 | 3–6 | AI service: provider registry, queue workers, credit reservation/refund, 12 tools | E2E real-provider job; failure refunds; cancellation cancels |
| 6 | 3 | Home dashboard rebuild (full spec) | Dashboard matches spec vs staging CMS |
| 7 | 4 | Editor upgrade (pan/zoom, multi-select, guides, text edit, shapes, drag layers) | Master §6 editor list passes |
| 8 | 5 | Templates/creative tools polish | 9 categories E2E |
| 9 | 6 | Play Billing + PSP, credits, entitlements | Server-verified sandbox purchase |
| 10 | 6 | Next.js admin panel (real API) | All admin actions permission-checked + audit-logged |
| 11 | 7 | Automated suites, monitoring, security verification | Scenarios 1–16 automated |
| 12 | 8 | Signing, store assets, deployment guide | Signed APK/AAB; guide executed on staging |

**Required client inputs (none block Phase 2):** AI provider + keys 【to be provided: AI provider and API keys】; payment strategy 【to be decided: payment provider】; staging/production hosts 【to be provided: backend hosts】; release keystore 【to be provided: keystore.properties】.

## Discrepancies found in prior-phase docs (correct in Phase 2, not silently)

- `PHASES.md` claims "My Creations gallery + delete" — no delete UI exists (HI-11).
- `PHASES.md` Phase 2/4 items marked ✅ delivered were verified as **structure only**; runtime verification remains open.
- Web-demo TEST-REPORT (41/41) is self-reported; treat as project-provided evidence, not independent.
