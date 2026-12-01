# Publishing to Instagram

InstaVault can publish approved posts in two ways.

## 1. Manual (works out of the box)

On the **Publishing** page each approved post has:

- **Download** – a ZIP with the edited images and `caption.txt`
- **Copy caption**
- **Mark as published** – records the date and, optionally, the link to the live post

Post it in the Instagram app, then mark it as published.

## 2. Direct publishing through Meta's API

> **Status:** implemented from Meta's Content Publishing documentation and covered by automated tests against a simulated Instagram API. It has **not** been run against a live Instagram account yet. Do a test post on an account you control before relying on it.

### What you need

1. An Instagram **professional** account (Business or Creator) for each destination.
2. A **Meta developer app** (<https://developers.facebook.com>) with the Instagram product added and the content-publishing permission:
   - *Instagram Login*: `instagram_business_basic`, `instagram_business_content_publish`
   - *Facebook Login*: `instagram_basic`, `instagram_content_publish`, `pages_read_engagement`
3. A **long-lived access token** for the account. For your own accounts you can generate one in the app dashboard. Publishing for accounts you do not own requires Meta's app review.
4. The InstaVault backend reachable on a **public https address**. Instagram downloads each image from it.

### Server settings (`backend/.env`)

```ini
PUBLIC_BASE_URL=https://your-backend.example.com

# Default, for Instagram Login tokens:
# INSTAGRAM_GRAPH_URL=https://graph.instagram.com/v26.0
# For Facebook Login tokens:
# INSTAGRAM_GRAPH_URL=https://graph.facebook.com/v26.0
```

Update the version in `INSTAGRAM_GRAPH_URL` when Meta retires the one in use.

### Connecting an account

1. **Instagram Accounts → Destination accounts**: add the username.
2. Choose **Connect to Instagram** and paste the access token.
   - Instagram Login tokens identify the account themselves.
   - For Facebook Login tokens, also enter the numeric Instagram user ID.
3. InstaVault checks the token with Instagram, then stores it encrypted. If the token belongs to a different username than the destination, the page warns you.

### Publishing

Approved posts whose destination is connected show **Publish now**. InstaVault then:

1. creates a media container per image (`POST /{ig-user-id}/media`)
2. for several images, creates a carousel container from them
3. waits until the container status is `FINISHED`
4. publishes it (`POST /{ig-user-id}/media_publish`) and stores the permalink

The post is then listed under **Published** with a link.

### Limits and things that go wrong

| Situation | What happens |
| --- | --- |
| More than 10 images | Refused before sending; remove images or post manually. |
| Caption over 2,200 characters | Refused before sending. |
| Image shape outside 4:5 – 1.91:1 | Instagram rejects it. Crop it in the editor (the 4:5 and 1:1 presets are safe). |
| Image is not a JPEG | Instagram may reject it. Cropping an image in InstaVault always produces a JPEG. |
| Token expired (long-lived tokens last about 60 days) | "Instagram refused the request". Disconnect and connect again with a new token. |
| An original image's link expired before it was cached | Publishing stops with a clear message; fetch the post again. |
| Meta's limit of 50 API posts per account per 24 hours | Instagram refuses further posts until the window passes. |

### Not included yet

- An in-app "Log in with Instagram" (OAuth) flow – tokens are pasted in.
- Automatic token refresh.
- Scheduling, videos/Reels and Stories.
