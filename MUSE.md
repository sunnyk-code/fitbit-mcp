# Fitbit Air for Muse

Personal fork changes based on ArnavSankhe/fitbit-mcp f714e2b. The original README covers the base server. Follow these overrides for this version.

## Connect

1. Use a new Google Cloud project with the Google Health API. Create an External web OAuth client. Start with only the Fitbit account as test user. Use the three read-only Google Health scopes in README and basic Google identity. Testing grants expire after seven days. Plan for reauthorization or complete Google's applicable production requirements.
2. Use a dedicated Cloudflare account namespace and an unused Worker name. Run npm ci, npm run type-check, npm test, then npm run setup. Supply the Google email linked to Fitbit as OWNER_EMAIL. Enter secrets only at the local Wrangler prompt. The callback and MCP routes both check the owner. Keep the generated KV ID local. Use a fresh deployment if changing owners.
3. Add the exact HTTPS Worker URL followed by /callback to Google OAuth redirect URIs. Confirm that a signed-out request to /mcp gets 401, and that no health records are returned without approval. Review the client and redirect destination before authorizing. Never paste credentials or tokens into Muse.
4. In Muse, ask to add a custom connector using the Worker URL followed by /mcp. Complete Google sign-in. Ask Muse to call get_devices, get_recovery, get_sleep and get_recovery_trends for 7 days. Compare the result with Google Health and check units, dates and data gaps before scheduling. Test one short scheduled run while the phone is locked.

## Suggested Muse task

Every day at 8:30 AM America/New_York call get_recovery and get_sleep for two days. Report last night's main sleep and stages, HRV in ms, resting heart rate in bpm, skin temperature change in Celsius and yesterday's steps and zone minutes. Compare with available personal baselines and give sample counts. Keep it under 120 words. Flag missing or stale records and never treat missing values as zero. If the connection fails tell me to reconnect. On Sundays add get_recovery_trends for 7 days. Use get_workouts for exercise questions. Avoid causal claims, diagnoses and invented readiness scores.

## Interpretation and privacy

The report selects the New York date. Google daily values follow the source calendar. Sleep uses Google's civil wake date when supplied, otherwise UTC. Check dates around travel. Morning values can update later. Trends compare adjacent completed periods, with 70% minimum coverage per metric. The morning reference excludes today and requires 7 observations over the prior 30 days. Skin delta uses Google's baseline, not a core temperature measurement.

The Worker reads live records. KV stores OAuth grants and tokens, protected by Cloudflare storage controls without additional application encryption for Google tokens. Restrict account access. Muse can retain responses. For removal, cancel the task, disconnect Muse, disconnect the Worker dashboard, revoke Google access and remove the dedicated Worker and KV after confirming no other use.
