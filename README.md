# Cosmic Tarot

Cosmic Tarot is a single-page, browser-based tarot reading application. It combines a mystical Tailwind CSS interface, animated card draws, a deck encyclopedia, optional sound effects, and AI-assisted interpretation through either Gemini or a local Ollama server.

## Features

- **Spread Reading mode** for one-card daily insight or three-card past/present/future readings.
- **Deck Explorer mode** for browsing and searching tarot card meanings by arcana or suit.
- **Card details modal** with keywords plus light and shadow interpretations.
- **Optional AI readings** that synthesize your question and drawn cards using Gemini, Ollama, or a free OpenRouter model.
- **No build step required**: the app runs directly from `index.html` and loads UI/audio libraries from public CDNs.

## Getting Started

### Run locally

1. Clone this repository.
2. Open `index.html` in a modern browser.

You can also serve the folder with any static file server if you prefer local HTTP URLs:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

### Run with server-side persistence

To make settings and the physical deck order perpetual across browsers and sessions, run the included Node.js server instead of a generic static server:

```bash
node server.js
```

Then visit `http://localhost:8000`. The app stores shared settings, AI provider configuration, Ollama model choices, and the current physical deck order in `data/server-state.json`. The server also mirrors the tarot card metadata and card artwork from GitHub into `data/assets/` as soon as it starts (only fetching what is missing, and retrying in the background with a growing delay if the network is not up yet), so once the startup log says `Tarot assets ready offline` it needs no internet connection, enriches any cards that lack upright or reversed descriptions, then serves them locally from `/assets/tarot-images.json` and `/assets/cards/<image>.jpg` so browsers do not repeatedly contact GitHub for card assets. Set `PORT` to choose a different port, `TAROT_DATA_DIR` to store state and cached assets somewhere outside the repository, or `TAROT_ASSET_CACHE_DIR` to store only the mirrored tarot assets elsewhere:

```bash
PORT=3018 TAROT_DATA_DIR=/var/lib/cosmic-tarot node server.js
TAROT_ASSET_CACHE_DIR=/var/cache/cosmic-tarot-assets node server.js
```

To refresh the mirrored card metadata and images on demand, run:

```bash
node server.js --refresh-assets
```

If the page is opened directly from disk or served without `server.js`, Cosmic Tarot automatically falls back to browser-local storage.

### Deploy with Docker

Use the included deployment script to build a minimal Node.js image and run Cosmic Tarot in Docker with server-side persistence enabled. The script defaults to port `3018`, or you can pass a different port as the first argument.

```bash
./deploy.sh
./deploy.sh 8080
```

Then visit `http://localhost:3018` unless you selected a custom port. The header shows the app version, the git commit the image was built from (with `-modified` if the checkout had uncommitted changes) and the build time, so you can confirm which build is running; `GET /api/version` returns the same. Docker deployments keep server-side settings, deck order, and mirrored tarot assets in the `cosmic-tarot-data` Docker volume.


### Card meanings

The repository's `tarot-images.json` holds curated keywords plus upright (light) and reversed (shadow) meanings for all 78 cards, based on the traditional Rider-Waite-Smith interpretations. `server.js` applies these on top of its mirrored or generated asset cache (matched by card name), so they always win. Set `TAROT_MEANINGS_FILE` to use a different curated file. Run `python3 validate_tarot_data.py tarot-images.json` after editing it.

### Generate local Ollama card meanings

Use the companion generator to ask a local Ollama model for fresh upright and reversed meanings for all 78 tarot cards. The script uses Bash plus the Python 3 standard library, includes the full Rider-Waite-Smith card list, preserves existing card image metadata when a source database is available, and writes a `tarot-images.json` file that the app can serve directly.

```bash
OLLAMA_MODEL=llama3.1 ./create_data.sh
```

By default, the generated database is written to `data/assets/tarot-images.json`, which `node server.js` serves at `/assets/tarot-images.json`. You can point the script at a different Ollama server, source file, or output file with environment variables:

```bash
OLLAMA_URL=http://localhost:11434 \
OLLAMA_MODEL=mistral \
SOURCE_FILE=data/assets/tarot-images.json \
OUTPUT_FILE=data/assets/tarot-images.json \
./create_data.sh
```

Run `./create_data.sh --help` for all options, or `./create_data.sh --list-cards` to print the 78-card sequence without calling Ollama.

### Optional AI setup

Open **AI Setup** in the app header to configure one of the supported providers:

- **Gemini**: paste and save a Gemini API key.
- **Ollama**: enter your local Ollama address, fetch available models, select one, and save.
- **OpenRouter**: paste and save an [OpenRouter API key](https://openrouter.ai/keys), then pick a free model (default `nvidia/nemotron-3.5-super-vl:free`). This needs `server.js` or Docker. The server only uses models whose ID ends in `:free`. Free models have request limits and can be busy or withdrawn, and some providers may keep or train on what you send, including your question; check your OpenRouter privacy settings. The key and its limits are shared by everyone who can open your copy of the app.

When the app is served by `server.js` (including Docker), AI requests go through the server: the Gemini and OpenRouter keys are stored only on the server and never sent to browsers, and the server talks to Ollama itself, so no `OLLAMA_ORIGINS` setup is needed. Enter the Ollama address as the server sees it; inside the container use `http://host.docker.internal:11434` for Ollama on the same machine (the deploy script maps that name to the host), or the machine's LAN address. Each card's curated upright or reversed meaning is included in the AI prompt so readings stay faithful to it. Set `GEMINI_MODEL` or `AI_TIMEOUT_MS` to change the Gemini model or the AI time limit.

Without AI configuration, the app still supports card drawing, card flipping, built-in interpretations, and deck exploration.

## Basic Controls

The reading has three screens, shown one at a time.

1. **Ask**: type a question (optional), choose one or three cards, pick the instant draw or the physical deck, and press **Begin**.
2. **Draw**: tap each card to turn it over, or use **Reveal all**. With the physical deck, shuffle and cut on the altar, then pick cards from the fan: the card under your mouse or finger rises. **Click** to take it, or on a touch screen slide along and **lift your finger**; slide off the fan before letting go to take nothing. With a keyboard, use the arrow keys and **Enter**. Cutting and moving a packet work the same way.
3. **Report**: overall advice first, then each card with what it means for your question. **Card details** holds the position, keywords, standard meaning and a link to the card's symbology.

**New reading** returns to the first screen. **Spread Reading / Deck Explorer** switches to the card encyclopedia and back without losing your place. An unfinished or finished reading is restored after a reload.

If an AI provider is set up, it is asked automatically as soon as the cards are drawn (with the physical deck, when the last card is dealt), so each draw uses one AI request. If it is not set up, or fails, the report shows the standard card meanings. Reloading never asks the AI again; use **Ask the AI** or **Try again** on the report.

## Roadmap

- Add saved reading history and export/share options.
- Add more spread layouts, such as Celtic Cross and relationship spreads.
- Improve accessibility for keyboard navigation and screen readers.
- Add automated tests and a lightweight development workflow for future changes.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
