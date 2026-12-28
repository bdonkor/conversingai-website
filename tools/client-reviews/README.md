# Client reviews

Customer reviews for any client's website (HTML, Next.js, React, WordPress, Wix, Shopify), managed from conversingai.com. Separate from our own reviews (`/admin`, `/review`), with its own database.

- `/client-reviews`: we add clients and switch them on or off. A client signs in with their own email and approves their own reviews. Sign-in is a 6-digit code by email.
- `/client-reviews/plans`: a new client picks a plan, proves their email and pays with Paystack. Starter is $19 a month for 1,000 reviews, Unlimited is $50. Prices live in `api/_client-reviews-billing.js` and are also written on `plans.html`/`plans.js`.
- `/r/<client>`: the page a customer uses to leave a review, in the client's name, logo and colour (`client-reviews/form.html`).
- `/client-reviews/widget.js`: shows approved reviews on the client's website. `/client-reviews` gives the two lines to paste.
- Server: `api/client-reviews.js` (anyone) and `api/client-reviews-admin.js` (signed in). Payment: `api/_client-reviews-billing.js`. Daily reminders: `api/client-reviews-cron.js`. Tables: `schema.sql`, then `schema-2-plans.sql`.

Settings in Vercel: `CLIENT_REVIEWS_DATABASE_URL`, the site's existing `SMTP_*`, `CRON_SECRET`, `PAYSTACK_SECRET_KEY` (sign-up stays closed until a live key is set), and optionally `CLIENT_REVIEWS_OWNER` (default info@conversingai.com).

**Never move or rename `/client-reviews/widget.js`, `/api/client-reviews` or `/r/`.** They are pasted into clients' websites. The widget has no `?v=`: a change reaches those websites within about ten minutes.

## Test
Put the connection string of the **test** database branch in `tools/client-reviews/.local/db.txt` (ignored by git), then run `node tools/client-reviews/dev.mjs` and, in a second window, `node tools/client-reviews/checks.mjs` and `node tools/client-reviews/checks-plans.mjs`. Email, Paystack and the exchange rate are pretend.
