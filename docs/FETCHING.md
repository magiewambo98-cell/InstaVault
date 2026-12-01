# Getting posts into InstaVault

The Dashboard offers three sources. Two of them cost nothing.

| Source | Cost | What it can read | What you need |
| --- | --- | --- | --- |
| **Upload** | Free | Anything you already have as image files | Nothing |
| **Instagram API** | Free | A connected account's own posts. With a Facebook Login token: any public Business/Creator account too | A Meta developer app and an access token |
| **Apify scraper** | Apify credit (there is a free plan) | Any public profile | An Apify API token |

There is no dependable free scraper for other people's Instagram accounts:
Instagram blocks anonymous scraping, especially from cloud servers, so
InstaVault does not ship one. The options below are the ones that keep working.

## Upload (free, no setup)

Dashboard → **Upload** → choose the folder, type the account the content comes
from, pick 1–20 images (JPEG, PNG or WebP, up to 15 MB each), add the caption
→ **Add post**. The post lands in the Content Library and behaves exactly like
a fetched one: create a draft, crop, queue, approve, publish.

## Instagram API (free, official)

This uses the same connection as direct publishing.

1. Create a Meta developer app and generate an access token for your
   Instagram professional account (see [PUBLISHING.md](PUBLISHING.md)).
   Reading needs the basic permission (`instagram_business_basic`, or
   `instagram_basic` with Facebook Login).
2. **Instagram Accounts** → add the account as a destination → **Connect to
   Instagram** → paste the token.
3. Dashboard → **Instagram API** → choose the account and date range →
   **Fetch posts**.

Reading does **not** need `PUBLIC_BASE_URL`; only publishing does.

### Reading other accounts ("business discovery")

Meta only offers this on the **Facebook Login** flavour of the API, and only
for public **Business or Creator** accounts (personal accounts cannot be read).
To switch it on:

```ini
INSTAGRAM_GRAPH_URL=https://graph.facebook.com/v26.0
```

Connect with a Facebook Login token **and** the numeric Instagram user ID. The
form then shows an "Other account" field.

### Limits

- Videos and Reels come in as their cover image.
- Meta may withhold `media_url` for some media (for example copyrighted
  audio); those posts are skipped.
- Long-lived tokens last about 60 days — reconnect with a new one when
  Instagram starts refusing requests.
- Built from Meta's documentation and tested against a simulated API, not yet
  against a live account.

## Apify scraper

Works for any public profile without Meta set-up. Create an account at
apify.com (the Free plan includes a small monthly credit and needs no card),
copy the API token from Apify Console → Settings → Integrations, and paste it
in **Settings → Apify account**. Administrators can save one shared token for
the whole team.
