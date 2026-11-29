# Cosmic Tarot

Cosmic Tarot is a browser-based tarot reading application. A reading happens at a full-screen, candlelit 3D table: you write your question on a paper slip, take cards from a fan, hear each card read aloud, and get an AI reading of your question on a sheet of paper. It also has a card library and AI readings through Gemini, Ollama or a free OpenRouter model.

## Features

- **The reading table**: one-card or three-card (past, present, future) readings at a 3D table drawn with three.js (`table.js`, with `vendor/three.module.js` served by the app itself).
- **Card by card**: each card you take is held up in turn with its meaning, read aloud by your browser's own voice (Google voices on Android and Chrome). **Voice on/off** sits in the top corner.
- **AI readings** of your question and cards using Gemini, Ollama or a free OpenRouter model, written while the cards are being read.
- **Card library** for browsing and searching card meanings by arcana or suit, from the **☰** menu.
- **No build step**: `index.html` holds the app, `table.js` the table.

## Getting Started

### Run locally

1. Clone this repository.
2. Serve the folder over HTTP (the table is a JavaScript module, which browsers will not load from a file opened from disk):

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

### Run with server-side persistence

To keep settings and the last reading across browsers and sessions, run the included Node.js server instead of a generic static server:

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

Open **AI setup** from the **☰** menu to configure one of the supported providers:

- **Gemini**: paste and save a Gemini API key.
- **Ollama**: enter your local Ollama address, fetch available models, select one, and save.
- **OpenRouter**: paste and save an [OpenRouter API key](https://openrouter.ai/keys), then pick a free model (default `nvidia/nemotron-3.5-super-vl:free`). This needs `server.js` or Docker. The server only uses models whose ID ends in `:free`. Free models have request limits and can be busy or withdrawn, and some providers may keep or train on what you send, including your question; check your OpenRouter privacy settings. The key and its limits are shared by everyone who can open your copy of the app.

When the app is served by `server.js` (including Docker), AI requests go through the server: the Gemini and OpenRouter keys are stored only on the server and never sent to browsers, and the server talks to Ollama itself, so no `OLLAMA_ORIGINS` setup is needed. Enter the Ollama address as the server sees it; inside the container use `http://host.docker.internal:11434` for Ollama on the same machine (the deploy script maps that name to the host), or the machine's LAN address. Each card's curated upright or reversed meaning is included in the AI prompt so readings stay faithful to it. Set `GEMINI_MODEL` or `AI_TIMEOUT_MS` to change the Gemini model or the AI time limit.

Without AI configuration, the app still reads each card's meaning and has the card library.

## Basic Controls

1. **Ask**: write a question on the slip (optional; the slip starts empty when the page opens and after each finished reading), choose **One card** or **Three cards**, then shuffle as you like: each tap of **Shuffle** is one riffle and **Cut** cuts the deck, as often as you want, or not at all. Touch the deck or press **Begin** to spread it just as it lies.
2. **Draw**: the deck is spread in a fan. The card under your mouse or finger rises. **Click** to take it, or on a touch screen slide along and **lift your finger**; slide off the fan before letting go to take nothing. With a keyboard, use the arrow keys and **Enter**. **Pick for me** takes the cards for you.
3. **Card by card**: each card is held up with its position, name, keywords and meaning, and read aloud when the voice is on. It moves on by itself when the voice finishes (or after six seconds with the voice off). **Next card** or tapping the table moves on sooner; with the voice on, tapping the card or **Hear again** repeats it.
4. **Report**: a sheet of paper with two pages. **The reading** is the AI's summary, a paragraph per card and its advice, with **Read it to me**. **The cards** has each card's full meaning, picture and advice. **See the table** shows the cards again; **New reading** gathers them up.

**The deck** is one real deck of 78 cards, kept between readings and shared through the server like the settings. The server keeps whichever copy of the deck was saved last, so a page left open on another device cannot put back an older deck, and such a page takes up the newest deck when you return to it or shuffle. Every shuffle and cut is done to the deck as the last reading left it, so the randomness builds up over readings; the cards just read are gathered back onto the top. Nothing is shuffled unless you choose to. The riffles follow the Gilbert–Shannon–Reeds model of a hand riffle, using the browser's cryptographic random numbers. Before a riffle one packet is sometimes turned round, which is how cards become reversed, so over time about half the deck lies reversed, as with a real deck. A brand-new deck keeps some of its box order until it has had about seven riffles, like a real one. **☰ → Inspect the deck** lists the deck from the top card down with each card's way up and how often it has been shuffled, and can start a new deck. Its **Mix** gauge compares the whole deck with a new pack, so it shows all the shuffling the deck has had over every reading, as *rising sequences* (runs of cards still in the order of a new pack, the measure behind "seven riffles mix a deck"): 1 for a new pack, at most double with each riffle, and about 40 for a deck shuffled at random, read as barely, partly, mostly or well mixed. About 8 riffles mix a new pack of 78 fully. The caption on the ask screen gives the same word after each shuffle, and the gauge also lists the riffles and cuts since the cards were last gathered.

If an AI provider is set up, it is asked as soon as the last card is taken, so each reading uses one AI request, and the reading is usually ready by the time the cards have been read. If it is not ready, the sheet says the reader is writing and fills in when the reply comes. If it is not set up, or fails, the sheet shows the card meanings with **Try again** or **AI setup**. A finished reading comes back after a reload, without asking the AI again; an unfinished one is not kept.

## Roadmap

- Add saved reading history and export/share options.
- Add more spread layouts, such as Celtic Cross and relationship spreads.
- Improve accessibility for keyboard navigation and screen readers.
- Add automated tests and a lightweight development workflow for future changes.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
