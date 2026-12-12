# Try-On Preflight

Tests Clothsy try-on on every product before shoppers see it.

Live: https://hackthefashion-global-26.ericzou.dev/

Track: Try-On Commerce (HackTheFashion Global'26). Preflight's output is the list of products where the Clothsy "Try It On" button can go live.

## What it does

Preflight is for the owner of a small Shopify or WooCommerce clothing store who is about to switch on the Clothsy try-on button. It runs the Clothsy AI try-on API on every product in the catalogue before any shopper sees a result.

The owner adds a reference model photo with consent, and gpt-5.5 checks that the photo shows one adult facing the camera from head to hips. Preflight picks the try-on photo for each product and skips flat-lays and close-ups. It also writes a plain garment title for the try-on. Then it runs one Clothsy try-on per product, 3 at a time, and shows the seconds each one has taken. gpt-5.5 compares each result with the garment photo on six attributes (colour, pattern, neckline, sleeves, length and details), and fixed rules in code turn that comparison into Ready, Fix image or Leave off. The owner can retry a product with its next ranked photo for 1 credit, switch the button on, and export a CSV with the verdict, the photo, the category and the try-on title of each product.

The demo catalogue has 12 fictional products.

## How Preflight uses the Clothsy API

All Clothsy calls run on the server (`lib/server/clothsy.ts`, `lib/server/queue.ts`) with the `clothsy-ai` SDK.

1. `POST /images` uploads the model photo and each picked garment photo.
2. `POST /tryons` starts a try-on with `consent: true`, the plain garment title and an `Idempotency-Key` of `<runId>-<productId>-<attempt>`.
3. `GET /tryons/{id}` is polled every 3 seconds until the try-on is done, with a 10-minute timeout.
4. `GET /account` reads the credit balance.

The queue runs 3 try-ons at a time and holds Clothsy to 12 starts, 50 polls and 25 uploads a minute. It retries a 429 or a 5xx with the same `Idempotency-Key`, and it resumes from SQLite after a restart without starting a try-on twice. An `INSUFFICIENT_CREDITS` reply pauses new starts and fails the waiting attempts.

The server saves each result byte for byte before the 24-hour result URL expires, so the IPTC AI label in the file stays. Every file in `lib/server` imports `server-only`. `npm run check:secrets` builds the app and fails if a live key or the name `CLOTHSY_API_KEY` is in `.next/static`.

The server compares each result with the model photo at 64 by 64 greyscale. A mean difference under 6 of 255 means Clothsy returned the model photo unchanged, and the product gets a mismatch on every attribute without a gpt-5.5 call.

## Run locally

Needs Node.js 22.

```bash
cp .env.example .env    # then fill in OPENAI_API_KEY, CLOTHSY_API_KEY and OWNER_TOKEN
PORT=3000 ./run.sh      # npm ci, npm run build, then next start on http://127.0.0.1:3000
curl -fsS http://127.0.0.1:3000/api/health
```

`run.sh` listens on `127.0.0.1`. Set `HOST=0.0.0.0` to listen on every interface. Without `CLOTHSY_API_KEY` the app starts, but live try-ons are off.

Environment variables (see `.env.example`):

- `CLOTHSY_API_KEY`: Clothsy key, server only.
- `OPENAI_API_KEY` and `OPENAI_MODEL`: OpenAI key and the model for the photo check, the photo pick and the result check (default `gpt-5.5`).
- `OWNER_TOKEN`: opening `/?owner=<token>` lifts the try-on caps in that browser.
- `LIVE_TRYONS_PER_VISITOR` (default 4), `LIVE_TRYONS_PER_DAY` (default 40) and `CREDIT_FLOOR` (default 5): the limits on live try-ons.
- `DATA_DIR`: folder for `app.db`, the model photos and the results (default `./data`).
- `PUBLIC_BASE_URL`: base for the photo URLs in the CSV export.
- `PORT`: required by `run.sh`.

## Test

```bash
./test.sh               # type check and unit and route tests (vitest), no credits spent
npm run e2e             # demo story (Playwright) against BASE_URL, needs a running app
e2e/run-local.sh        # demo story against a local build and a fake Clothsy API (e2e/fake-clothsy.mjs)
```

`e2e/run-local.sh` needs `OWNER_TOKEN` and `OPENAI_API_KEY` in `.env` and no Clothsy key. It sets `CLOTHSY_BASE_URL` to the fake server, which fails the first Sunday Dot Dress try-on and returns the person photo unchanged for the first City Trench and Harbour Tee try-ons. The photo checks, the picks and the result checks still call OpenAI.

## Stack

Next.js 15 (App Router), React 19 and TypeScript on Node.js 22. `clothsy-ai` SDK for try-ons. `openai` SDK with gpt-5.5 (Responses API, strict JSON schema) for the photo checks and the result checks, and gpt-image-2 at build time for the catalogue photos (`scripts/make-catalog.ts`). SQLite through `better-sqlite3`, image work with `sharp`, input checks with `zod`. Tests with vitest and Playwright. Umami for analytics.

## Consent

The house model photo goes into the repo only with the consent recorded in `docs/consent.md`. A visitor confirms consent before uploading a photo, and every try-on call to Clothsy sends `consent: true`. `scripts/pin-run.ts` refuses a run on a visitor's photo, so a visitor's photo is never made public.

## Limits

- No live Clothsy try-on has run yet, because no Clothsy key was on the server during the build. All Clothsy code is tested against a fake fetch and a local fake Clothsy server. The live site cannot start a try-on until the key is set.
- No recorded run is pinned yet, so the "Open recorded run" path has nothing to show. `npm run pin` pins one after the first live run on the house model photo.
- The catalogue is 12 fictional products. Preflight does not import a store's own catalogue and does not write anything back to a store.
- Each run uses one reference model photo, so a run does not test other body types.

## Built with AI tools

Try-On Preflight was designed and built with Claude Code (Anthropic) agents running my scripted hackathon pipeline. I set the direction in the pipeline's rules, and I tested the product and reviewed this submission before I sent it. The agents researched the hackathon and picked the idea, and they wrote most of the code. They also drafted this writeup and helped edit the demo video. OpenAI gpt-image-2 made the photos of the 12 fictional catalogue products and the test model photo. The product uses gpt-5.5 to check the photos and the results, and Clothsy makes every try-on image with an AI-made label.

## License

MIT, see `LICENSE`.
