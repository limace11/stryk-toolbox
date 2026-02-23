# Facebook Marketing API Reference

API v24.0 — Base URL: `https://graph.facebook.com/v24.0`
Auth: `Authorization: Bearer {token}` header
Scopes: `email, public_profile, ads_read, business_management`

---

## GET /me

Returns user profile (no `data` wrapper).

```json
{ "id": "1234567890123456", "name": "Jane Doe", "email": "jane@example.com" }
```

---

## GET /me/adaccounts

Paginated. Fields: `id, account_id, name, account_status, currency, timezone_name`

- `id` = `"act_XXXXXXX"` (with prefix)
- `account_id` = `"XXXXXXX"` (without prefix)

### account_status values

| Value | Status |
|---|---|
| 1 | ACTIVE |
| 2 | DISABLED |
| 3 | UNSETTLED |
| 7 | PENDING_RISK_REVIEW |
| 8 | PENDING_SETTLEMENT |
| 9 | IN_GRACE_PERIOD |
| 100 | PENDING_CLOSURE |
| 101 | CLOSED |

---

## GET /act_{id}/campaigns

Paginated. Key fields: `id, name, status, objective, daily_budget, lifetime_budget, buying_type, special_ad_categories, created_time, updated_time`

- `status`: `ACTIVE`, `PAUSED`, `DELETED`, `ARCHIVED`
- `objective`: `OUTCOME_LEADS`, `OUTCOME_SALES`, `OUTCOME_TRAFFIC`, etc.
- `buying_type`: `AUCTION` (most common)
- Budgets = **strings in cents** (`"1000"` = 10.00 EUR)
- `lifetime_budget` absent if `daily_budget` is used (mutually exclusive)
- Dates: ISO with timezone `"2025-12-12T17:11:34+0100"`

---

## GET /act_{id}/adsets

Paginated. Key fields: `id, name, status, campaign_id, optimization_goal, billing_event, daily_budget, lifetime_budget, targeting, created_time`

- `targeting` is an **inline JSON object** (not a string):
  ```json
  {
    "age_max": 65, "age_min": 18,
    "geo_locations": { "countries": ["US"], "location_types": ["home", "recent"] }
  }
  ```
- `optimization_goal`: `OFFSITE_CONVERSIONS`, `LEAD_GENERATION`, etc.
- `billing_event`: `IMPRESSIONS` (most common)
- Budget rules same as campaigns

### Fetching adsets for a campaign

Two approaches:
1. Nested: `GET /{campaign_id}?fields=adsets{id,name,...}`
2. Filtered: `GET /act_{id}/adsets?filtering=[{field:"campaign.id",operator:"IN",value:[...]}]`

---

## GET /act_{id}/ads (with creative nested)

Paginated. Use `creative{id,image_url,thumbnail_url,...}` for nested expansion.

**Must URL-encode** the `fields` param when it contains curly braces.

```json
{
  "id": "120237...",
  "creative": {
    "id": "853733...",
    "thumbnail_url": "https://scontent-...",
    "video_id": "2282001...",
    "effective_object_story_id": "770217..._2282001...",
    "object_story_spec": { ... },
    "asset_feed_spec": { ... }
  }
}
```

- `image_url` absent for videos (use `thumbnail_url`)
- `object_story_spec` is an **object** (not a JSON string)
- `asset_feed_spec` contains DCO variations (bodies, titles, videos, images)

---

## GET /act_{id}/adcreatives

Paginated. Key fields: `id, name, object_type, object_story_spec, asset_feed_spec, thumbnail_url, image_url, video_id`

- `object_type`: `VIDEO`, `SHARE`, `STATUS`, etc.
- `object_story_spec` contains the full post structure:
  ```json
  {
    "page_id": "770217...",
    "instagram_user_id": "17841477...",
    "video_data": {
      "video_id": "...",
      "title": "...",
      "message": "...",
      "call_to_action": { "type": "LEARN_MORE", "value": { "link": "..." } },
      "image_url": "..."
    }
  }
  ```
- `asset_feed_spec` for DCO creatives:
  - `videos[]` with `video_id` and `adlabels`
  - `bodies[]` with `text`
  - `titles[]` with `text`
  - `call_to_action_types[]`
  - `asset_customization_rules[]` for placements

---

## GET /act_{id}/insights

Paginated. Key params: `time_range`, `time_increment=1`, `level=ad`

- `time_range` = URL-encoded JSON: `{"since":"2026-02-04","until":"2026-02-11"}`
- `date_preset=last_90d` as alternative to `time_range`
- Returns **empty array** (no error) if no spend in period

### CRITICAL: 2-call split required

**`actions` + `quality_ranking` in the same request = 500 error!**

**Call 1 — Main metrics:**
```
spend, impressions, reach, clicks, ctr, cpm, cpc, frequency,
actions, cost_per_action_type, purchase_roas, action_values,
video_play_actions, video_p25_watched_actions, video_p50_watched_actions,
video_p75_watched_actions, video_p95_watched_actions, video_p100_watched_actions,
video_avg_time_watched_actions
```

**Call 2 — Rankings (separate!):**
```
ad_id, quality_ranking, engagement_rate_ranking, conversion_rate_ranking
```

### Core metrics

| Field | Format | Notes |
|---|---|---|
| `spend` | `"12.34"` | Account currency |
| `impressions` | `"469"` | |
| `reach` | `"9"` | |
| `clicks` | `"2"` | |
| `ctr` | `"22.222222"` | Percentage |
| `cpm` | `"41.111111"` | |
| `cpc` | `"0.185"` | **Absent if clicks=0** |
| `frequency` | `"1"` | |

### Action metrics (arrays)

| Field | Format |
|---|---|
| `actions` | `[{action_type, value}]` |
| `cost_per_action_type` | `[{action_type, value}]` |
| `purchase_roas` | `[{action_type, value}]` or **absent** |
| `action_values` | `[{action_type, value}]` or **absent** |

### Observed action_types

```
link_click, landing_page_view, omni_landing_page_view,
page_engagement, post_engagement, post_interaction_gross,
onsite_conversion.post_net_like, post_reaction, video_view
```
E-commerce: `purchase`, `omni_purchase`, `add_to_cart`, `initiate_checkout`
Leads: `lead`, `onsite_conversion.lead_grouped`

### Video metrics (all arrays `[{action_type: "video_view", value}]`)

| Field | What it measures |
|---|---|
| `video_play_actions` | Play count |
| `video_p25_watched_actions` | 25% watched |
| `video_p50_watched_actions` | 50% watched |
| `video_p75_watched_actions` | 75% watched |
| `video_p95_watched_actions` | 95% watched |
| `video_p100_watched_actions` | 100% watched |
| `video_avg_time_watched_actions` | Avg watch time in **seconds** |

### Rankings

| Field | Values |
|---|---|
| `quality_ranking` | `"UNKNOWN"`, `"BELOW_AVERAGE_10"`, `"BELOW_AVERAGE_35"`, `"AVERAGE"`, `"ABOVE_AVERAGE"` |
| `engagement_rate_ranking` | Same scale |
| `conversion_rate_ranking` | Same scale |

### Breakdowns

| Breakdown | Status | Values |
|---|---|---|
| `age` | OK | `"18-24"`, `"25-34"`, `"35-44"`, `"45-54"`, `"55-64"`, `"65+"` |
| `gender` | OK | `"female"`, `"male"`, `"unknown"` |
| `country` | OK | ISO codes `"US"`, `"FR"` |
| `publisher_platform` | OK | `"facebook"`, `"instagram"`, `"audience_network"`, `"messenger"` |
| `platform_position` | INVALID alone | Must combine with `publisher_platform` |
| `publisher_platform,platform_position` | OK | `"feed"`, `"story"`, `"reels"`, `"rewarded_video"` |
| `device_platform` | OK | `"desktop"`, `"mobile_app"`, `"mobile_web"` |
| `age,gender` | OK | Both keys added to response |

---

## Fields That DON'T Exist

These are **silently ignored** (no error, just missing from response):

| Wrong name | Correct alternative |
|---|---|
| `conversions` | Extract from `actions[]` by `action_type` |
| `cost_per_conversion` | Extract from `cost_per_action_type[]` |
| `video_avg_watchtime_actions` | `video_avg_time_watched_actions` |
| `video_average_time_watched_actions` | `video_avg_time_watched_actions` |

---

## Pagination

- Cursor-based: `paging.cursors.after` for next page
- `paging.next` = full URL for next page
- Iterate: follow `paging.next` until absent
- Max per page: 500 (Facebook default: 25)

## GET /act_{id}/adimages

Returns images by hash. Key fields: `hash, url, url_128, width, height, name, created_time`

**Batch lookup by hash:**
```
GET /act_{id}/adimages?fields=hash,url,width,height&hashes=["abc123","def456"]
```

Response:
```json
{
  "data": [
    { "hash": "abc123", "url": "https://scontent-...", "width": 720, "height": 900 }
  ]
}
```

- `url` = full-resolution CDN URL (**expires in ~4-5 days**)
- `url_128` = 128px thumbnail
- `hash` = **permanent identifier** — use for deduplication and re-fetching

---

## GET /act_{id}/advideos

Returns ad account videos with source URLs. Key fields: `id, source, length, title, thumbnails`

```json
{
  "data": [
    {
      "id": "677005072015349",
      "source": "https://scontent-..../video.mp4",
      "length": 48.166,
      "title": "Special Offer",
      "thumbnails": { "data": [{ "uri": "...", "width": 1080, "height": 1350 }, ...] }
    }
  ]
}
```

- `source` = **downloadable .mp4 URL** (expires in hours)
- `length` = duration in seconds
- `thumbnails.data[]` = 9-28 thumbnails at various resolutions (largest typically 1080x1350)
- ⚠️ `source` works with **user token** on this endpoint (unlike direct video lookup)

---

## GET /{video_id}?fields=source

Get video source URL for a specific video.

⚠️ **Requires page token** — user token returns NULL for `source`.

**Get page tokens:**
```
GET /me/accounts?fields=id,name,access_token
```

**Then fetch video source with page token:**
```
GET /{video_id}?fields=id,source,length,title,thumbnails,picture
```

| Field | With user token | With page token |
|---|---|---|
| `id` | ✅ | ✅ |
| `source` | ❌ NULL | ✅ download URL |
| `length` | ✅ | ✅ |
| `title` | ✅ | ✅ |
| `thumbnails` | ✅ | ✅ |
| `picture` | ✅ | ✅ |
| `permalink_url` | ✅ (relative) | ✅ |

---

## GET /me/accounts

Returns pages the user manages, with **page access tokens**.

Fields: `id, name, access_token, category`

```json
{
  "data": [
    { "id": "111111111111111", "name": "My Page", "access_token": "EAABwz..." },
    { "id": "222222222222222", "name": "Another Page", "access_token": "EAABwz..." }
  ]
}
```

Page tokens are needed for:
- Video `source` field
- Page-level content access

---

## GET /me/permissions

Check token permissions.

```json
{
  "data": [
    { "permission": "ads_read", "status": "granted" },
    { "permission": "pages_read_engagement", "status": "granted" },
    { "permission": "pages_show_list", "status": "granted" }
  ]
}
```

Known granted permissions (via Facebook Login for Business config):
`email, ads_read, ads_management, business_management, pages_read_engagement, pages_show_list, pages_manage_ads, instagram_basic, instagram_branded_content_*`

---

## Dynamic Creative (asset_feed_spec) Structure

Three patterns exist:

### Pattern 1: Text-only DCO (media in object_story_spec)
```json
{
  "asset_feed_spec": {
    "bodies": [{"text": "Body 1"}, {"text": "Body 2"}],
    "titles": [{"text": "Title 1"}, {"text": "Title 2"}],
    "descriptions": [{"text": "..."}]
  },
  "object_story_spec": {
    "link_data": { "image_hash": "abc123", "message": "..." }
  }
}
```

### Pattern 2: Multi-media DCO
```json
{
  "asset_feed_spec": {
    "images": [{"hash": "abc123"}, {"hash": "def456"}],
    "bodies": [{"text": "Body 1"}, {"text": "Body 2"}],
    "titles": [{"text": "Title 1"}]
  }
}
```

Or with videos:
```json
{
  "asset_feed_spec": {
    "videos": [
      {"video_id": "123", "thumbnail_url": "https://..."},
      {"video_id": "456", "thumbnail_url": "https://..."},
      {"video_id": "789", "thumbnail_url": "https://..."}
    ],
    "bodies": [{"text": "Hey"}]
  }
}
```

### Pattern 3: Static (no asset_feed_spec)
```json
{
  "object_story_spec": {
    "video_data": {
      "video_id": "123",
      "title": "...",
      "message": "..."
    }
  }
}
```

**Combinations formula:** `max(images + videos, 1) × bodies × titles`

---

## GET /{post_id}/comments

Fetch comments on a page post (including dark/unpublished ad posts). Requires page token + `pages_read_user_content` permission.

**Post ID format**: `{pageId}_{postId}` from `AdCreative.effective_object_story_id`

**Key fields**: `id, message, from, created_time, like_count, comment_count, attachment, parent`

```
GET /v24.0/{pageId}_{postId}/comments
    ?fields=id,message,from,created_time,like_count,comment_count,attachment
    &limit=50
    &filter=toplevel
    &order=reverse_chronological
    &summary=true
```

### Comment fields

| Field | Description |
|---|---|
| `id` | Unique comment ID |
| `message` | Comment text |
| `from` | Author `{id, name}` — may be absent for non-app users (since v12+) |
| `created_time` | ISO datetime |
| `like_count` | Number of likes on the comment |
| `comment_count` | Number of replies |
| `attachment` | Media attachment (image, video, link) |
| `parent` | Parent comment (for replies) |

### Filters

| Filter | Behavior |
|---|---|
| `filter=toplevel` | Only top-level comments (no replies) |
| `filter=stream` | All comments including hidden ones |

### Count-only mode (no `pages_read_user_content`)

With only `pages_read_engagement`, use nested field expansion to get comment counts without reading content:

```
GET /{post_id}?fields=comments.summary(true).limit(0)
```

Returns: `{ comments: { summary: { total_count: 25 } } }`

### Required permissions

| Permission | What it enables |
|---|---|
| `pages_read_engagement` | See comment counts (summary), list posts |
| `pages_read_user_content` | **Read actual comment content** — REQUIRED |
| `pages_manage_engagement` | Reply to / moderate comments (future) |

### Token chain

```
User token → GET /me/accounts?fields=id,access_token → Page token
Page token → GET /{post_id}/comments → Comments
```

⚠️ User token alone returns `(#200) Missing Permissions` or `(#10)` depending on granted permissions.

---

## GET /{post_id}?fields=comments.summary(true)

Get comment count for a post without reading content. Only needs `pages_read_engagement`.

Returns: `{ id: "...", comments: { summary: { total_count: 25 }, data: [] } }`

---

## Rate Limiting

- Headers: `x-app-usage`, `x-ad-account-usage`, `x-business-use-case-usage`
- Error codes: 17 (ad account rate limit), 80004 (app rate limit)
- `FacebookClient` handles automatically with retry + exponential backoff
