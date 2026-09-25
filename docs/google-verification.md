# Google verification checklist

Use this when you're ready to open the app to people beyond your 100 test users, or to stop the 7-day sign-in expiry.

## Before you submit

- [ ] Worker deployed at a stable URL (a `workers.dev` URL is fine; a custom domain looks better).
- [ ] `/` (homepage) and `/privacy` load and describe what the app does.
- [ ] OAuth consent screen filled in: app name, logo (optional), support email, developer contact.
- [ ] Authorised domain: your `workers.dev` domain (or custom domain).
- [ ] Homepage URL and privacy policy URL set on the consent screen to the URLs above.
- [ ] Only the three read-only Health scopes requested.

## What Google asks for

1. **Scope justification** (one paragraph each). Suggested text:

   > *activity_and_fitness.readonly* — Reads the user's daily steps, distance, calories, active zone minutes and logged workouts so the user's AI assistant can summarise their activity on request. Data is fetched live and not stored.

   > *sleep.readonly* — Reads sleep sessions and stages so the assistant can answer questions like "how did I sleep last week?". Fetched live, not stored.

   > *health_metrics_and_measurements.readonly* — Reads heart rate, resting heart rate, HRV and weight so the assistant can report trends. Fetched live, not stored.

2. **Demo video** (2–3 minutes, unlisted YouTube is fine). Show:
   - The homepage with the app name visible.
   - Adding the connector in Claude, clicking Connect.
   - The Google sign-in and consent screen with the three scopes.
   - Asking Claude a question and getting an answer from the data.
   - The dashboard, and the Disconnect button.

3. **Security assessment (CASA)** — Google may require it because refresh tokens are stored server-side. Check the current requirement on the [Health API policy page](https://developers.google.com/health/policies/health-api-developer-user-data-policy). If required, pick an authorised lab from Google's list; the basic tier is a self-scan and some labs charge little or nothing.

## After approval

- Set the consent screen to **In production**.
- Sign-ins no longer expire after 7 days and the 100-user cap is gone.
- Existing users should remove and re-add the connector once to get a long-lived token.
