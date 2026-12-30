# Client reviews

Customer reviews for any client's website (HTML, Next.js, React, WordPress, Wix, Shopify), managed from conversingai.com. Separate from our own reviews (`/admin`, `/review`), with its own database.

- `/client-reviews`: we add clients and switch them on or off. A client signs in with their own email and approves their own reviews. Sign-in is a 6-digit code by email.
- `/client-reviews/plans`: a new client proves their email and gets 5 free credits, or also buys a pack with Paystack: 25 for $15, 100 for $45, 300 for $99. A credit is used the first time a review is approved. Credits do not expire and reviews stay on the website when they run out. Prices live in `api/_client-reviews-billing.js` and are also written on `plans.html` and in the blog post that compares us with Google.
- `/r/<client>`: the page a customer uses to leave a review, in the client's name, logo and colour (`client-reviews/form.html`).
- `/client-reviews/widget.js`: shows approved reviews on the client's website. `/client-reviews` gives the two lines to paste.
- Server: `api/client-reviews.js` (anyone) and `api/client-reviews-admin.js` (signed in). Payment: `api/_client-reviews-billing.js`. Daily job: `api/client-reviews-cron.js`. Welcome email, tips and the emails about few or no credits left: `api/_client-reviews-tips.js`, with the stop link at `/client-reviews/emails`. Tables: `schema.sql`, then `schema-2-plans.sql` , `schema-3-yearly.sql` , `schema-4-trial.sql`, `schema-5-invoices.sql`, `schema-6-tips.sql` and `schema-7-credits.sql`.

Settings in Vercel: `CLIENT_REVIEWS_DATABASE_URL`, the site's existing `SMTP_*`, `CLIENT_REVIEWS_SMTP_PASS` (the password of the info@conversingai.com mailbox, so emails come from it; without it, or if it is wrong, they come from `SMTP_USER`), `CRON_SECRET`, `PAYSTACK_SECRET_KEY` (paying stays closed until a live key is set; the free credits work without it), and optionally `CLIENT_REVIEWS_OWNER` (default info@conversingai.com).

**Never move or rename `/client-reviews/widget.js`, `/api/client-reviews` or `/r/`.** They are pasted into clients' websites. The widget has no `?v=`: a change reaches those websites within about ten minutes.

## Test
Put the connection string of the **test** database branch in `tools/client-reviews/.local/db.txt` (ignored by git), then run `node tools/client-reviews/dev.mjs` and, in a second window, `node tools/client-reviews/checks.mjs` , `checks-credits.mjs`, `checks-accounts.mjs` and `checks-tips.mjs`. Email, Paystack and the exchange rate are pretend.
