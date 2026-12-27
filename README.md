# Technical document search

Static HTML/CSS/JS, no build step, no external libraries.

## Run
Put `index.html`, `styles.css`, `app.js` and `docs.json` in one folder, then:

    python -m http.server 8000

Open http://localhost:8000. Opening `index.html` directly (file://) works, but shows only the two sample records in `#docs-schema`, so the test queries will not pass.

## Modes
- **Keyword** (baseline): every term must appear in the title, keywords, summary or category. Case and Vietnamese accents are ignored.
- **AI-assisted summary**: same results, plus a summary of the top 3 with citations. By default it copies sentences from `docs.json`; no AI model is called.

## Optional AI endpoint
Set `API_URL` in `app.js` to your own server-side proxy. Keep API keys on the server.

- Request: `{ "query": "...", "sources": [{ "n": 1, "title": "...", "summary": "..." }] }`
- Response: `{ "sentences": [{ "text": "...", "cite": 1 }] }`

If offline, timed out (8 s), failed or malformed, the local summary is shown.

## Data
`docs.json` holds hand-written summaries and links to public documentation. Do not add private or confidential data: every visitor can read the file, and with an endpoint set, queries and summaries are sent to it. The linked sites need a network connection and may change.

## Limitations
- Substring matching: short terms can match inside longer words. No typo tolerance, synonyms or translation.
- The summary covers only the text in `docs.json`, not the linked pages.
- Citation numbers are checked for range, not for whether the source supports the sentence.
