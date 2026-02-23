# Facebook API Gotchas

21 critical pitfalls that cause silent bugs. Check this list before writing any parser or sync logic.

---

## 1. Budgets are strings in cents

`daily_budget: "1000"` = **10.00 EUR**, not 1000 EUR. Always divide by 100.

## 2. All metrics are strings

`spend: "12.34"` → must `parseFloat()`. Never assume numbers.

## 3. Fields with curly braces must be URL-encoded

`creative{id,image_url}` → the `fields` param must be URL-encoded or the curly braces break the request.

## 4. Dates have timezone offsets

`"2025-12-12T17:11:34+0100"` → parse with `new Date()`, don't split strings.

## 5. Empty insights = empty array, no error

No spend in period → `{ data: [] }`, not an error. Handle gracefully.

## 6. `account_id` vs `id`

- `id = "act_123"` (with prefix)
- `account_id = "123"` (without prefix)

Use `id` for API calls, `account_id` for display.

## 7. `object_story_spec` is an object

It's inline JSON, **not a string to parse**. In rare historical cases it might be a string — handle both.

## 8. actions + rankings = 500 error

**NEVER** request `actions` and `quality_ranking` in the same API call. Always split into 2 separate requests. See [API Reference](API-REFERENCE.md#critical-2-call-split-required).

## 9. `platform_position` can't be used alone

Must be combined with `publisher_platform`: `breakdown=publisher_platform,platform_position`

## 10. Missing fields = absent, not null

When a metric has no data (e.g. `cpc` with 0 clicks, `purchase_roas` with 0 purchases), the **key is absent** from the response. Not null, not 0 — just missing. Always use optional chaining.

## 11. Video metrics are arrays

All video metrics return `[{action_type: "video_view", value: "30"}]`, not a plain number. Extract `.value` from the first element.

## 12. `conversions` field doesn't exist

There is no `conversions` field. Extract conversions from the `actions[]` array by filtering on `action_type` (e.g. `lead`, `purchase`, `omni_purchase`). Same for costs: use `cost_per_action_type[]`.

## 13. Video `source` requires page token or advideos endpoint

`GET /{video_id}?fields=source` with a **user token** always returns **NULL** (field absent). Two working approaches:
- **Page token**: `GET /me/accounts?fields=access_token` → use page token → `GET /{video_id}?fields=source` ✅
- **Advideos endpoint**: `GET /act_{id}/advideos?fields=id,source,length` with user token ✅

Never rely on user token for video source URLs.

**IMPORTANT**: Some videos referenced by creatives are NOT in the ad account's `/advideos` list. These are typically **Page-owned videos** uploaded directly to a Facebook Page rather than the ad account library. They exist on Facebook (metadata is accessible: `length`, `created_time`) but `source` is null with user token AND they return empty results from `/advideos?filtering=[{field:id,...}]`. The ONLY way to get their `source` URL is with a **Page Token**. In practice, ~15% of ad videos may fall in this category. Mark them as unavailable rather than retrying.

## 14. CDN URLs expire in ~4-5 days

All `scontent-*.fbcdn.net` URLs (thumbnail_url, image_url) expire. The `oe` query param is a hex-encoded Unix timestamp of expiration. **Never store these as permanent URLs.** Use `image_hash` and `video_id` as stable identifiers, and download/backup to R2 immediately.

## 15. DCO creatives have 3 different patterns

Dynamic Creative Optimization (`asset_feed_spec` present) has 3 patterns:

| Pattern | asset_feed_spec contains | Media location |
|---|---|---|
| **Text-only DCO** | bodies[], titles[] but NO images/videos | `object_story_spec` (link_data or video_data) |
| **Multi-media DCO** | images[] and/or videos[] + text variants | `asset_feed_spec` directly |
| **Static** | absent | `object_story_spec` only |

**Always check BOTH** `asset_feed_spec` and `object_story_spec` for media.

## 16. DCO images are hashes, not URLs

`asset_feed_spec.images[]` = `[{hash: "abc123"}]` — just the hash, no URL. Resolve via `/act_{id}/adimages?hashes=["abc123"]` to get the download URL.

## 17. Two different video_ids per creative

- `creative.video_id` = ad-specific video copy (used in the ad delivery)
- `object_story_spec.video_data.video_id` = original page video

These are often **different IDs** pointing to the same content. Use `creative.video_id` for the ad-level video, and check `object_story_spec` for the source video.

## 18. Comments require `pages_read_user_content`

`pages_read_engagement` lets you see comment **counts** via `comments.summary(true).limit(0)` but NOT read comment **content**. Fetching `/{post_id}/comments` returns `(#200) Missing Permissions`. You need `pages_read_user_content` to actually read comments on page posts. This permission requires Facebook App Review for production use.

## 19. `effective_object_story_id` not always present

Some ads (especially catalog ads, lead form ads) may not have an `effective_object_story_id` on their creative. This means no associated page post exists, so no comments endpoint is available. A whole ad account can have 100+ ads with zero `effective_object_story_id` values.

## 20. Business Manager pages not in `/me/accounts`

`/me/accounts` only returns pages the user **personally** manages. Pages managed through a Business Manager require `/{page_id}?fields=access_token` as a fallback to get page tokens. Without the right page token, comments fetching fails.

## 21. Adding a permission doesn't update existing tokens

Adding a new permission (e.g. `pages_read_user_content`) to your Facebook app config or Login for Business config does **NOT** retroactively grant it to existing user tokens. The user must **re-authenticate** (disconnect + reconnect Facebook) to get a new token with the updated scopes. Check with `GET /me/permissions` to verify which permissions a token actually has.
