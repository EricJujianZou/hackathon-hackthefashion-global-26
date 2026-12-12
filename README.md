# Try-On Preflight

Try-On Preflight lets an online clothing store test Clothsy AI try-on on every product before shoppers see it: it picks the right photo for each product, runs the try-ons, and flags each result that changed the garment.

Track: Try-On Commerce (HackTheFashion Global'26).

Status: built. Every API route and screen works. Live try-ons need `CLOTHSY_API_KEY`; without it the catalogue offers the recorded run, once one is pinned with `npm run pin`.

## Run

Needs Node.js 22.

```bash
cp .env.example .env    # then fill in OPENAI_API_KEY, CLOTHSY_API_KEY and OWNER_TOKEN
PORT=3000 ./run.sh      # installs, builds and starts on http://127.0.0.1:3000
curl -fsS http://127.0.0.1:3000/api/health
```

`run.sh` binds to `127.0.0.1`; set `HOST=0.0.0.0` to listen on every interface. Without `CLOTHSY_API_KEY` the app starts, live try-ons are off and the recorded run still opens.

## Test

```bash
./test.sh               # type check and unit and route tests (vitest), no credits spent
npm run e2e             # demo story (Playwright) against BASE_URL, needs a running product
e2e/run-local.sh        # demo story against a local build and a fake Clothsy API (e2e/fake-clothsy.mjs)
```

`e2e/run-local.sh` needs `OWNER_TOKEN` and `OPENAI_API_KEY` in `.env`, and no Clothsy key: it sets `CLOTHSY_BASE_URL` to the fake, which fails the first Sunday Dot Dress try-on and returns the person photo unchanged for the first City Trench and Harbour Tee try-ons. The photo checks, picks and result checks still call OpenAI.

## Built with AI tools

This project was built with the help of AI coding tools (Claude Code by Anthropic). Every line was reviewed and run by the author.

The 12 catalogue product photos are fictional and AI-generated with OpenAI `gpt-image-2` by `scripts/make-catalog.ts`. Try-on results come from the Clothsy AI try-on API and are labelled as AI-made on screen and in the file metadata.

## License

MIT, see `LICENSE`.
