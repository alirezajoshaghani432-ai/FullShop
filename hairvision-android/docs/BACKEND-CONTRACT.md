# Backend Contract — HairVision Android (v1)

One secure backend serves **both** the Android app and the Admin Dashboard.
All endpoints are HTTPS, versioned under `/v1/`, JSON, bearer-token authenticated
(access + refresh; refresh rotation). Errors: `{ "code": "...", "message": "..." }`
with proper HTTP status (401/403/409/422/429/500).

## Auth
| Method | Path | Notes |
|---|---|---|
| POST | `auth/register` | `{email, password, name}` → tokens + user |
| POST | `auth/login` | `{email, password}` → tokens + user (rate-limited 6/min) |
| POST | `auth/refresh` | `{refresh_token}` → rotated tokens |
| POST | `auth/logout` | invalidates token pair |
| POST | `auth/forgot-password` | never confirms account existence |
| DELETE | `account` | full deletion incl. photos |

## Catalog & favorites
| Method | Path |
|---|---|
| GET | `hairstyles?q&gender&cat&page&limit` → `{items, page, pages, total}` |
| GET | `hairstyles/{id}` |
| POST / DELETE | `favorites/{hairstyleId}` |

## Remote CMS config (published by Admin Dashboard)
| Method | Path | Notes |
|---|---|---|
| GET | `config/app` | `{app_name, hero_title, hero_subtitle, banners[], section_order[], maintenance_mode, maintenance_message, min_supported_version, force_update, support_email, terms_url, privacy_url}` |

Content changes apply **without an app update**. Native changes (permissions, new SDKs, binary resources) still require a release.

## AI generation
| Method | Path | Notes |
|---|---|---|
| POST | `generations` | `{hairstyle_id, hair_color_id?, photo_base64, consent_granted}` → job `{id, status: queued}` — requires `consent_granted: true`; server validates format/size/face visibility |
| GET | `generations/{id}` | poll: `queued → processing → succeeded/failed/cancelled`; success carries `result_image_url`, `credits_spent` |
| POST | `generations/{id}/cancel` | best-effort cancellation |
| DELETE | `generations/{id}` | user-controlled deletion |
| GET | `generations?page&limit` | history |

Rules: identity preservation (face/skin/expression) is a provider prompt/contract requirement; failed jobs return `failure_reason` and refund credits server-side; no client-side success simulation exists.

## Billing & credits
| Method | Path | Notes |
|---|---|---|
| GET | `billing/credits` | `{plan_credits_left, purchased_credits, monthly_quota}` |
| GET | `billing/plans` | server-controlled pricing incl. `play_product_id` |
| POST | `billing/google-play/verify` | `{purchase_token, product_id}` → server verifies with Play Developer API → entitlement (Phase 5). **The client never self-confirms payment.** |
| POST | `credits/redeem-coupon` | `{code}` — validated server-side, immutable ledger entry |

## Admin-only API
User management, hairstyle/category/banner/section CMS, AI provider config (secrets server-side only), credit ledger adjustments, broadcast notifications, coupons, tickets, audit logs — see the web Admin Dashboard (`admin.html`) module list and `API-SPEC.md` in the web deliverable.

## Non-negotiables
- Rate limiting on auth + generation endpoints.
- Upload validation: format (jpeg/png/webp), ≤ 8 MB, min 256px, face visible.
- Image retention policy: scans/derivatives expire (default 30d) unless saved; deletion cascades.
- Photos are never used for training without explicit, logged consent.
- No secrets in the client: provider keys, signing keys, service accounts stay server/CI-side.
