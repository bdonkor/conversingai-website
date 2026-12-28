# Client reviews

Customer reviews for any client's website (HTML, Next.js, React, WordPress, Wix, Shopify), managed from conversingai.com. Separate from our own reviews (`/admin`, `/review`), with its own database.

- `/client-reviews`: we add clients and switch them on or off. A client signs in with their own email and approves their own reviews. Sign-in is a 6-digit code by email.
- `/r/<client>`: the page a customer uses to leave a review, in the client's name, logo and colour (`client-reviews/form.html`).
- `/client-reviews/widget.js`: shows approved reviews on the client's website. `/client-reviews` gives the two lines to paste.
- Server: `api/client-reviews.js` (anyone) and `api/client-reviews-admin.js` (signed in). Tables: `schema.sql`.

Settings in Vercel: `CLIENT_REVIEWS_DATABASE_URL`, the site's existing `SMTP_*`, and optionally `CLIENT_REVIEWS_OWNER` (default info@conversingai.com).

**Never move or rename `/client-reviews/widget.js`, `/api/client-reviews` or `/r/`.** They are pasted into clients' websites. The widget has no `?v=`: a change reaches those websites within about ten minutes.

## Test
Put the connection string of the **test** database branch in `tools/client-reviews/.local/db.txt` (ignored by git), then run `node tools/client-reviews/dev.mjs` and, in a second window, `node tools/client-reviews/checks.mjs`. No real email is sent.
