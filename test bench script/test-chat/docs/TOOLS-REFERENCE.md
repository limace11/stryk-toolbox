# AI Chat Tools Reference

All 11 LLM tools defined in `src/lib/ai/tools.ts`. Every tool is created by `createScopedTools(adAccountIds, accountNames)` — the `adAccountIds` are bound at creation time and implicit in every query. Supports single and multi-account scoping.

All tools return `{ error: "..." }` on failure (never throw). Always check for the `error` key.

Max rows returned per tool: **50**.

**Common fields across creative tools** (getTopCreatives, getCreativeDetails, compareCreatives, searchCreatives, getVideoPerformance):
- All include full AI analysis fields from `creative_analyses` (via `creative_assets` join at `position=0`)
- All include R2 URLs with media-type-aware resolution (VIDEO: `r2ThumbnailUrl` for image, `r2Url` for video; IMAGE: `r2Url` for image)
- All include `totalResults` and `costPerResult`

---

## 1. getAccountOverview

Get high-level account metrics (spend, ROAS, impressions, clicks, conversions) for a date range.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| daysBack | number | 30 | Number of days to look back |

### Test Command

```bash
pnpm chat:test --test tool --tool getAccountOverview --from-db admin@creaflow.app
pnpm chat:test --test tool --tool getAccountOverview --from-db admin@creaflow.app --days 7
```

### Returns

```json
{
  "daysBack": 30,
  "accountName": "My Account",
  "totalSpend": 12345.67,
  "totalImpressions": 1500000,
  "totalReach": 800000,
  "totalClicks": 25000,
  "totalConversions": 500,
  "totalPurchaseValue": 45000.00,
  "roas": 3.64,
  "ctr": 1.67,
  "cpc": 0.49,
  "cpm": 8.23,
  "activeCampaigns": 12,
  "activeAds": 85,
  "totalResults": 500,
  "costPerResult": 24.69
}
```

### Multi-Account Returns

When scoped to multiple accounts, returns `isMultiAccount: true` with `grandTotal` (aggregated) and `perAccount` (array of per-account breakdowns, each with the same fields + `adAccountId` + `accountName`).

### Notes

- Returns 0 for all metrics if no data in the period
- ROAS = totalPurchaseValue / totalSpend
- `activeCampaigns` and `activeAds` = COUNT DISTINCT of campaigns/ads that have insights in the period (not necessarily status=ACTIVE)
- Uses COALESCE(SUM(), 0) so never returns null
- `totalResults` and `costPerResult` included (results = Facebook optimization events)

---

## 2. getTopCreatives

Get top-performing creatives ranked by ROAS, CTR, CPC, spend, or cost per result. Includes creative content, AI analysis, and R2 media URLs.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| daysBack | number | 30 | Number of days to look back |
| sortBy | enum | "costPerResult" | One of: `roas`, `ctr`, `cpc`, `spend`, `costPerResult` |
| mediaType | enum | "ALL" | Filter by media type: `ALL`, `VIDEO`, `IMAGE` |
| limit | number | 10 | Max results (capped at 50) |

### Test Command

```bash
pnpm chat:test --test tool --tool getTopCreatives --from-db admin@creaflow.app
pnpm chat:test --test tool --tool getTopCreatives --from-db admin@creaflow.app --sort-by ctr --limit 5 --days 7
pnpm chat:test --test tool --tool getTopCreatives --from-db admin@creaflow.app --sort-by roas --media-type VIDEO --limit 5
```

### Returns

```json
{
  "daysBack": 30,
  "sortBy": "costPerResult",
  "count": 10,
  "creatives": [
    {
      "adId": "clxyz...",
      "adName": "UGC Video - Testimonial v2",
      "adStatus": "ACTIVE",
      "adAccountId": "clxyz...",
      "accountName": "My Account",
      "headline": "Transform your routine",
      "primaryText": "Our customers love...",
      "description": "Shop now",
      "callToAction": "SHOP_NOW",
      "imageUrl": "https://r2.example.com/thumbnail.jpg",
      "thumbnailUrl": "https://r2.example.com/thumbnail.jpg",
      "videoUrl": "https://r2.example.com/video.mp4",
      "mediaType": "VIDEO",
      "imageDescription": "Woman holding product...",
      "imageTags": ["ugc", "testimonial", "product"],
      "hookVisual": "Close-up of product being unboxed",
      "keyFrameDescriptions": ["Unboxing scene", "Product demo", "Before/after"],
      "textOverlays": "50% OFF TODAY",
      "videoTranscript": "Hey guys, I just tried this product and...",
      "videoSummary": "UGC testimonial about product effectiveness",
      "hookText": "Hey guys, I just tried this product",
      "videoDuration": 32,
      "creativeType": "UGC",
      "emotionalTone": "excited",
      "adFormat": "SINGLE_VIDEO",
      "productVisibility": "HIGH",
      "detectedText": "50% OFF",
      "dominantColors": ["#FFFFFF", "#FF6B35"],
      "totalSpend": 1500.00,
      "totalImpressions": 250000,
      "totalClicks": 5000,
      "totalConversions": 120,
      "totalPurchaseValue": 9600.00,
      "ctr": 2.00,
      "cpc": 0.30,
      "roas": 6.40,
      "totalResults": 120,
      "costPerResult": 12.50
    }
  ]
}
```

### Notes

- Only returns creatives with spend > 0 in the period (HAVING clause)
- `cpc` and `costPerResult` sort use ASC (lower is better), all others use DESC
- `costPerResult` uses 999999 for ads with 0 results (pushes them to the end in ASC)
- Joins: ads -> adInsights (INNER), ads -> adCreatives (LEFT), adCreatives -> creativeAssets position=0 (LEFT), creativeAssets -> creativeAnalyses (LEFT)
- Analysis fields come from `creative_analyses` via `creative_assets` join (may be null if not yet processed)
- R2 URLs: VIDEO gets `r2ThumbnailUrl` as imageUrl, `r2Url` as videoUrl; IMAGE gets `r2Url` as imageUrl
- `mediaType` filter works on `adCreatives.mediaType` column — creatives with NULL mediaType are excluded from VIDEO/IMAGE filters

---

## 3. getCreativeDetails

Get full details of a specific ad including creative content, AI analysis, and performance metrics.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| adId | string | (required) | The ad ID (internal Stryk ID, not Facebook ID) |
| daysBack | number | 30 | Number of days to look back for metrics |

### Test Command

```bash
pnpm chat:test --test tool --tool getCreativeDetails --from-db admin@creaflow.app --tool-arg adId=clxyz123
```

### Returns

```json
{
  "adId": "clxyz123",
  "adName": "UGC Video - Testimonial v2",
  "adStatus": "ACTIVE",
  "adAccountId": "clxyz...",
  "facebookAdId": "23456789012345",
  "headline": "Transform your routine",
  "primaryText": "Our customers love...",
  "description": "Shop now",
  "callToAction": "SHOP_NOW",
  "linkUrl": "https://example.com/product",
  "imageUrl": "https://r2.example.com/thumbnail.jpg",
  "videoUrl": "https://r2.example.com/video.mp4",
  "thumbnailUrl": "https://r2.example.com/thumbnail.jpg",
  "mediaType": "VIDEO",
  "imageDescription": "Woman holding product in bathroom setting",
  "imageTags": ["ugc", "testimonial", "product"],
  "hookVisual": "Close-up of product being unboxed",
  "keyFrameDescriptions": ["Unboxing scene", "Product demo", "Before/after"],
  "textOverlays": "50% OFF TODAY",
  "detectedText": "50% OFF",
  "dominantColors": ["#FFFFFF", "#FF6B35"],
  "videoTranscript": "Hey guys, I just tried this product and...",
  "videoSummary": "UGC testimonial about product effectiveness",
  "hookText": "Hey guys, I just tried this product",
  "videoDuration": 32,
  "creativeType": "UGC",
  "emotionalTone": "excited",
  "adFormat": "SINGLE_VIDEO",
  "productVisibility": "HIGH",
  "accountName": "My Account",
  "metrics": {
    "daysBack": 30,
    "totalSpend": 1500.00,
    "totalImpressions": 250000,
    "totalClicks": 5000,
    "totalConversions": 120,
    "totalPurchaseValue": 9600.00,
    "totalReach": 180000,
    "ctr": 2.00,
    "cpc": 0.30,
    "cpm": 6.00,
    "frequency": 1.39,
    "totalResults": 120,
    "costPerResult": 12.50,
    "roas": 6.40
  }
}
```

### Notes

- Returns `{ error: "Ad not found or access denied" }` if the adId doesn't exist or doesn't belong to the scoped ad account
- Two separate queries: one for ad+creative+analysis+R2 data, one for aggregated insights
- Uses spread `...adRow` then overrides `imageUrl`/`thumbnailUrl`/`videoUrl` with R2 media-type-aware resolution
- `frequency` metric is included (average over the period)
- Analysis fields (`imageDescription`, `videoTranscript`, `hookVisual`, etc.) will be null if the creative hasn't been processed yet

---

## 4. detectCreativeFatigue

Detect creatives showing signs of fatigue: declining CTR, rising CPC, or high frequency. Compares last 7 days vs previous 7 days.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| thresholdPercent | number | 20 | Min % decline in CTR or increase in CPC to flag as fatigued |

### Test Command

```bash
pnpm chat:test --test tool --tool detectCreativeFatigue --from-db admin@creaflow.app
pnpm chat:test --test tool --tool detectCreativeFatigue --from-db admin@creaflow.app --tool-arg thresholdPercent=10
```

### Returns

```json
{
  "thresholdPercent": 20,
  "fatiguedCount": 3,
  "fatigued": [
    {
      "adId": "clxyz123",
      "adName": "Static Image - Promo Banner",
      "adAccountId": "clxyz...",
      "accountName": "My Account",
      "facebookAdId": "23456789012345",
      "recentCtr": 0.85,
      "previousCtr": 1.42,
      "ctrChange": -40.1,
      "recentCpc": 1.20,
      "previousCpc": 0.75,
      "cpcChange": 60.0,
      "frequency": 4.2,
      "totalSpend": 850.00,
      "reasons": [
        "CTR dropped 40.1%",
        "CPC increased 60.0%",
        "High frequency: 4.2"
      ]
    }
  ]
}
```

### Notes

- Fixed comparison window: last 7 days vs previous 7 days (days 8-14). NOT configurable via `daysBack`
- Three fatigue signals checked independently:
  - CTR decline > threshold% (default 20%)
  - CPC increase > threshold% (default 20%)
  - Frequency > 3.0 (hardcoded, not affected by threshold)
- Only ads with spend > 0 in BOTH periods are compared (need baseline)
- Results sorted by totalSpend descending (highest spend fatigue first — most urgent)
- Capped at 50 results
- Uses `inArray()` for matching ad IDs (not raw SQL `ANY()`)

---

## 5. compareCreatives

Compare 2-5 ads side by side with aggregated performance metrics and full AI analysis.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| adIds | string[] | (required) | Array of 2-5 internal Stryk ad IDs |
| daysBack | number | 30 | Number of days to look back |

### Test Command

```bash
pnpm chat:test --test tool --tool compareCreatives --from-db admin@creaflow.app --tool-arg adIds=clxyz1,clxyz2,clxyz3
```

### Returns

```json
{
  "daysBack": 30,
  "count": 3,
  "comparison": [
    {
      "adId": "clxyz1",
      "adName": "UGC Video v1",
      "adStatus": "ACTIVE",
      "adAccountId": "clxyz...",
      "accountName": "My Account",
      "headline": "Try this",
      "primaryText": "Our product...",
      "description": "Shop now",
      "callToAction": "SHOP_NOW",
      "imageUrl": "https://r2.example.com/thumbnail.jpg",
      "thumbnailUrl": "https://r2.example.com/thumbnail.jpg",
      "videoUrl": "https://r2.example.com/video.mp4",
      "mediaType": "VIDEO",
      "imageDescription": "Product on table",
      "imageTags": ["ugc", "testimonial"],
      "hookVisual": "Close-up product shot",
      "keyFrameDescriptions": ["Intro", "Demo", "CTA"],
      "textOverlays": "LIMITED OFFER",
      "videoTranscript": "Hey check this out...",
      "videoSummary": "Product demo video",
      "hookText": "Hey check this out",
      "videoDuration": 25,
      "creativeType": "UGC",
      "emotionalTone": "enthusiastic",
      "adFormat": "SINGLE_VIDEO",
      "productVisibility": "HIGH",
      "detectedText": "LIMITED OFFER",
      "dominantColors": ["#000000", "#FFFFFF"],
      "totalSpend": 2000.00,
      "totalImpressions": 300000,
      "totalClicks": 6000,
      "totalConversions": 150,
      "totalPurchaseValue": 12000.00,
      "ctr": 2.00,
      "cpc": 0.33,
      "roas": 6.00,
      "frequency": 1.50,
      "totalResults": 150,
      "costPerResult": 13.33
    }
  ]
}
```

### Notes

- Zod validation enforces min 2, max 5 ad IDs
- Uses `inArray()` for array matching (not raw SQL `ANY()`)
- INNER JOIN on adInsights means ads with 0 spend won't appear in results
- `count` in response may be less than input array length (some ads may have no insights data)
- Full creative analysis fields included (same as getTopCreatives) — joins via `creative_assets` position=0
- R2 URLs with media-type-aware resolution

---

## 6. getCampaignBreakdown

Get performance breakdown by campaign with aggregate metrics.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| daysBack | number | 30 | Number of days to look back |

### Test Command

```bash
pnpm chat:test --test tool --tool getCampaignBreakdown --from-db admin@creaflow.app
pnpm chat:test --test tool --tool getCampaignBreakdown --from-db admin@creaflow.app --days 7
```

### Returns

```json
{
  "daysBack": 30,
  "count": 8,
  "campaigns": [
    {
      "campaignId": "clxyz...",
      "campaignName": "Prospecting - TOF - Broad",
      "campaignStatus": "ACTIVE",
      "objective": "OUTCOME_SALES",
      "adAccountId": "clxyz...",
      "accountName": "My Account",
      "totalSpend": 5000.00,
      "totalImpressions": 800000,
      "totalClicks": 12000,
      "totalConversions": 200,
      "totalPurchaseValue": 18000.00,
      "totalReach": 500000,
      "ctr": 1.50,
      "cpc": 0.42,
      "roas": 3.60,
      "adCount": 15,
      "totalResults": 200,
      "costPerResult": 25.00
    }
  ]
}
```

### Notes

- Ordered by total spend descending (biggest spenders first)
- Joins campaigns -> adInsights on `facebookCampaignId` (not internal ID)
- `adCount` = distinct ads with insights in the period
- Max 50 campaigns returned
- Campaigns with 0 insights in the period are excluded (INNER JOIN)

---

## 7. getSpendTrend

Get daily spend, impressions, clicks, and ROAS trend over time.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| daysBack | number | 30 | Number of days to look back |

### Test Command

```bash
pnpm chat:test --test tool --tool getSpendTrend --from-db admin@creaflow.app
pnpm chat:test --test tool --tool getSpendTrend --from-db admin@creaflow.app --days 90
```

### Returns

```json
{
  "daysBack": 30,
  "dataPoints": 28,
  "trend": [
    {
      "date": "2026-01-15T00:00:00.000Z",
      "spend": 450.00,
      "impressions": 75000,
      "clicks": 1200,
      "conversions": 25,
      "totalResults": 25,
      "costPerResult": 18.00,
      "roas": 3.20
    }
  ]
}
```

### Multi-Account Returns

When scoped to multiple accounts, includes `isMultiAccount: true` and `perAccountSummary` array with `adAccountId`, `accountName`, `totalSpend`, `roas` per account.

### Notes

- Ordered by date ascending (oldest first) — ready for charting
- `dataPoints` may be less than `daysBack` (days with 0 spend have no rows)
- `date` is a Date object (ISO string in JSON)
- No limit clause — returns ALL days in the range (max ~90 data points typically)
- Useful for spotting spend patterns, daily fluctuations, and ROAS trends

---

## 8. getAdSetPerformance

Get performance breakdown by ad set, optionally filtered by campaign. Includes targeting info.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| daysBack | number | 30 | Number of days to look back |
| campaignId | string | (optional) | Filter by campaign ID (internal Stryk ID) |

### Test Command

```bash
pnpm chat:test --test tool --tool getAdSetPerformance --from-db admin@creaflow.app
pnpm chat:test --test tool --tool getAdSetPerformance --from-db admin@creaflow.app --tool-arg campaignId=clxyz123
```

### Returns

```json
{
  "daysBack": 30,
  "campaignId": null,
  "count": 15,
  "adSets": [
    {
      "adSetId": "clxyz...",
      "adSetName": "Broad 18-65 US",
      "adSetStatus": "ACTIVE",
      "adAccountId": "clxyz...",
      "accountName": "My Account",
      "optimizationGoal": "OFFSITE_CONVERSIONS",
      "bidStrategy": "LOWEST_COST_WITHOUT_CAP",
      "targeting": { "age_min": 18, "age_max": 65, "geo_locations": { "countries": ["US"] } },
      "totalSpend": 3000.00,
      "totalImpressions": 500000,
      "totalClicks": 8000,
      "totalConversions": 100,
      "totalPurchaseValue": 9000.00,
      "ctr": 1.60,
      "cpc": 0.38,
      "roas": 3.00,
      "adCount": 8,
      "totalResults": 100,
      "costPerResult": 30.00
    }
  ]
}
```

### Notes

- `targeting` is the raw JSON stored from Facebook (can be complex nested object)
- Joins adSets -> adInsights on `facebookAdSetId`
- When `campaignId` is provided, filters on `adSets.campaignId` (internal ID)
- Ordered by total spend descending
- Max 50 ad sets returned

---

## 9. searchCreatives

Search creatives by text in headline, primary text, description, image description, or video transcript. Returns matching creatives with performance data and full AI analysis.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| query | string | (required) | Search term (case-insensitive ILIKE) |
| daysBack | number | 90 | Number of days to look back for performance data |

### Test Command

```bash
pnpm chat:test --test tool --tool searchCreatives --from-db admin@creaflow.app --prompt "testimonial"
pnpm chat:test --test tool --tool searchCreatives --from-db admin@creaflow.app --prompt "free shipping" --days 30
```

### Returns

```json
{
  "query": "testimonial",
  "daysBack": 90,
  "count": 5,
  "results": [
    {
      "adId": "clxyz...",
      "adName": "UGC - Testimonial v3",
      "adStatus": "ACTIVE",
      "adAccountId": "clxyz...",
      "accountName": "My Account",
      "headline": "Real customer testimonial",
      "primaryText": "Here's what our customers say...",
      "description": "Shop now",
      "callToAction": "SHOP_NOW",
      "imageUrl": "https://r2.example.com/thumbnail.jpg",
      "thumbnailUrl": "https://r2.example.com/thumbnail.jpg",
      "videoUrl": "https://r2.example.com/video.mp4",
      "mediaType": "VIDEO",
      "imageDescription": "Woman giving testimonial on camera",
      "videoTranscript": "I've been using this for 3 months and...",
      "imageTags": ["ugc", "testimonial"],
      "hookVisual": "Selfie-style woman speaking to camera",
      "keyFrameDescriptions": ["Intro selfie", "Product show", "Before/after"],
      "textOverlays": null,
      "videoSummary": "Customer testimonial about product results",
      "hookText": "I've been using this for 3 months",
      "videoDuration": 45,
      "creativeType": "UGC",
      "emotionalTone": "authentic",
      "adFormat": "SINGLE_VIDEO",
      "productVisibility": "MEDIUM",
      "detectedText": null,
      "dominantColors": ["#F5F5F5", "#333333"],
      "totalSpend": 800.00,
      "totalImpressions": 120000,
      "totalClicks": 2400,
      "totalConversions": 50,
      "roas": 5.00,
      "totalResults": 50,
      "costPerResult": 16.00
    }
  ]
}
```

### Notes

- Uses `ILIKE` (case-insensitive) with `%query%` wildcard
- Searches across 5 fields: `headline`, `primaryText`, `description` (adCreatives), `imageDescription`, `videoTranscript` (creativeAnalyses)
- Default `daysBack` is **90** (not 30 like most other tools) — wider window for search
- LEFT JOIN on adInsights means creatives with 0 spend still appear in results
- Max 50 results, no specific ordering (DB default)
- Full AI analysis fields included (same as getTopCreatives)
- R2 URLs with media-type-aware resolution

---

## 10. getVideoPerformance

Get performance data for video creatives including hook rate, completion rate, transcript, watch time metrics, and full AI analysis. Supports sorting by video-specific metrics.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| daysBack | number | 30 | Number of days to look back |
| sortBy | enum | "spend" | One of: `spend`, `watchTime`, `hookRate`, `completionRate`, `plays` |
| limit | number | 10 | Max results (capped at 50) |

### Test Command

```bash
pnpm chat:test --test tool --tool getVideoPerformance --from-db admin@creaflow.app
pnpm chat:test --test tool --tool getVideoPerformance --from-db admin@creaflow.app --limit 20 --days 14
pnpm chat:test --test tool --tool getVideoPerformance --from-db admin@creaflow.app --sort-by hookRate --limit 5
pnpm chat:test --test tool --tool getVideoPerformance --from-db admin@creaflow.app --sort-by completionRate
```

### Returns

```json
{
  "daysBack": 30,
  "sortBy": "spend",
  "count": 8,
  "videos": [
    {
      "adId": "clxyz...",
      "adName": "UGC Video - Hook v2",
      "adStatus": "ACTIVE",
      "adAccountId": "clxyz...",
      "accountName": "My Account",
      "headline": "You won't believe this",
      "primaryText": "Watch how...",
      "description": "Shop now",
      "callToAction": "SHOP_NOW",
      "imageUrl": "https://r2.example.com/thumbnail.jpg",
      "thumbnailUrl": "https://r2.example.com/thumbnail.jpg",
      "videoUrl": "https://r2.example.com/video.mp4",
      "mediaType": "VIDEO",
      "imageDescription": "Product close-up",
      "imageTags": ["product", "close-up"],
      "hookVisual": "Dramatic product reveal",
      "keyFrameDescriptions": ["Hook shot", "Demo", "Results", "CTA"],
      "textOverlays": "LIMITED TIME OFFER",
      "videoTranscript": "Hey guys, check this out...",
      "videoSummary": "Product demo with strong hook",
      "hookText": "Hey guys, check this out",
      "videoDuration": 28,
      "creativeType": "UGC",
      "emotionalTone": "excited",
      "adFormat": "SINGLE_VIDEO",
      "productVisibility": "HIGH",
      "detectedText": "LIMITED TIME OFFER",
      "dominantColors": ["#000000", "#FF0000"],
      "totalSpend": 2500.00,
      "totalImpressions": 400000,
      "totalVideoPlays": 350000,
      "hookRate": 72.5,
      "completionRate": 18.3,
      "avgWatchTime": 8.5,
      "p25Watched": 253750,
      "p50Watched": 157500,
      "p75Watched": 87500,
      "p100Watched": 64050,
      "ctr": 1.80,
      "conversions": 80,
      "roas": 4.80,
      "totalResults": 80,
      "costPerResult": 31.25
    }
  ]
}
```

### Notes

- Filters on `adCreatives.mediaType = "VIDEO"` — only video creatives
- **hookRate** = (p25Watched / totalVideoPlays) * 100 — measures first 25% retention
- **completionRate** = (p100Watched / totalVideoPlays) * 100 — measures full watch-through
- **sortBy options**:
  - `spend` (default) — total spend DESC
  - `watchTime` — average watch time in seconds DESC
  - `hookRate` — computed hook rate (p25/plays) DESC
  - `completionRate` — computed completion rate (p100/plays) DESC
  - `plays` — total video plays DESC
- Video metrics come from `adInsights` columns: `videoPlays`, `videoP25Watched`, `videoP50Watched`, `videoP75Watched`, `videoP100Watched`, `videoAvgWatchTime`
- Uses SQL computed columns with `.as()` aliases for sorting (`hook_rate_calc`, `completion_rate_calc`, `avg_watch_time`, `total_video_plays`, `total_spend`)
- Only videos with spend > 0 (HAVING clause)
- Full AI analysis fields included (same as getTopCreatives)
- R2 URLs with media-type-aware resolution

---

## 11. listCampaigns

List all campaigns with their status, objective, and budgets. Optionally filter by status.

### Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| status | enum | "ALL" | One of: `ACTIVE`, `PAUSED`, `ARCHIVED`, `ALL` |

### Test Command

```bash
pnpm chat:test --test tool --tool listCampaigns --from-db admin@creaflow.app
pnpm chat:test --test tool --tool listCampaigns --from-db admin@creaflow.app --tool-arg status=ACTIVE
```

### Returns

```json
{
  "statusFilter": "ALL",
  "count": 12,
  "campaigns": [
    {
      "id": "clxyz...",
      "facebookCampaignId": "23456789012345",
      "name": "Prospecting - TOF - Broad",
      "status": "ACTIVE",
      "objective": "OUTCOME_SALES",
      "buyingType": "AUCTION",
      "dailyBudget": 5000,
      "lifetimeBudget": null,
      "adAccountId": "clxyz...",
      "accountName": "My Account"
    }
  ]
}
```

### Notes

- NO performance metrics — this is a lightweight listing tool. Use `getCampaignBreakdown` for metrics
- Ordered by name ascending (alphabetical)
- Max 50 campaigns
- `dailyBudget` and `lifetimeBudget` are stored as-is from Facebook (already divided by 100 during sync, in account currency)
- Only queries the `campaigns` table, no joins
