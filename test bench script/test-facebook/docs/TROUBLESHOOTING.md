# Facebook API Troubleshooting

Common errors and how to fix them.

---

## Token Errors

### Error: "Invalid OAuth access token" (code 190)

**Cause**: Token expired or revoked.
**Fix**:
1. Check token in DB: `mcp__postgres__query` → `SELECT * FROM stryk."FacebookIntegration" WHERE "userId" = '...'`
2. Try decrypting: the token might be corrupted
3. User needs to re-authenticate via `/connect`

### Error: "Error validating access token: Session has expired" (code 190, subcode 463)

**Cause**: Long-lived token expired (normally lasts 60 days).
**Fix**: User must reconnect Facebook via OAuth flow.

### Error: "Error validating access token: The user has not authorized application" (code 190, subcode 458)

**Cause**: User removed the app from their Facebook settings.
**Fix**: User must reconnect and re-authorize.

---

## Permission Errors

### Error: "Unsupported get request" (code 100)

**Cause**: Missing `ads_read` permission or wrong scope.
**Fix**: Check that OAuth scopes include `ads_read`. Re-authenticate if needed.

### Error: "User does not have permission to manage ad account" (code 273)

**Cause**: The FB user doesn't have access to the requested ad account.
**Fix**: Verify account access with `--test accounts` first.

---

## Rate Limits

### Error code 17: "User request limit reached"

**Cause**: Ad account rate limit hit.
**Fix**: `FacebookClient` retries automatically with exponential backoff. If persistent:
- Reduce `--limit` parameter
- Add delays between tests
- Wait 5-10 minutes

### Error code 80004: "Application request limit reached"

**Cause**: App-level rate limit.
**Fix**: Wait 60 minutes. Check `x-app-usage` header for current usage %.

---

## Insights Errors

### 500 Internal Server Error (code 1, subcode 99)

**Cause**: Requesting `actions` and `quality_ranking` in the same call.
**Fix**: Split into 2 API calls. See [Gotcha #8](GOTCHAS.md#8-actions--rankings--500-error).

### Empty response `{ data: [] }`

**Cause**: No spend/data in the requested time period. This is NOT an error.
**Fix**: Try a wider date range with `--days 90` or check a different account.

### Fields silently missing from response

**Cause**: Requested a field that doesn't exist (e.g. `conversions`). Facebook ignores invalid fields without error.
**Fix**: Check [Fields That Don't Exist](API-REFERENCE.md#fields-that-dont-exist) for correct names.

---

## Connection Errors

### Test bench: "Cannot decrypt token"

**Cause**: `DB_ENCRYPTION_KEY` mismatch or token stored in plaintext.
**Fix**:
1. Check `.env.local` has `DB_ENCRYPTION_KEY`
2. `safeDecrypt()` handles both encrypted and plaintext — check the error details
3. Re-encrypt: delete the integration and reconnect

### Test bench: "No FacebookIntegration found"

**Cause**: User hasn't connected Facebook yet.
**Fix**: Run the OAuth flow first via the app's `/connect` page.

---

## Quick Diagnostic Steps

1. **Test connectivity**: `pnpm fb:test --test me` — if this fails, it's a token issue
2. **Test account access**: `pnpm fb:test --test accounts` — if empty, permission issue
3. **Test with verbose**: add `--verbose` to see raw API responses
4. **Check DB state**: `mcp__postgres__query` to inspect tokens and integration records
5. **Check logs**: look in `logs/fb-test-bench/` for the full response markdown
