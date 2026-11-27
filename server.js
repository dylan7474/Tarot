const http = require('node:http');
const https = require('node:https');
const { promises: fs, readFileSync } = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 8000);
const ROOT = __dirname;
const DATA_DIR = process.env.TAROT_DATA_DIR || path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'server-state.json');
const ASSET_CACHE_DIR = process.env.TAROT_ASSET_CACHE_DIR || path.join(DATA_DIR, 'assets');
const ASSET_CARDS_DIR = path.join(ASSET_CACHE_DIR, 'cards');
const TAROT_JSON_FILE = path.join(ASSET_CACHE_DIR, 'tarot-images.json');
const GITHUB_ASSET_BASE_URL = 'https://raw.githubusercontent.com/metabismuth/tarot-json/master';
const CURATED_MEANINGS_FILE = process.env.TAROT_MEANINGS_FILE || path.join(ROOT, 'tarot-images.json');
const ASSET_REFRESH_REQUESTED = process.argv.includes('--refresh-assets');

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
};

const defaultState = {
  geminiApiKey: '',
  aiProvider: 'gemini',
  ollamaAddress: 'http://localhost:11434',
  ollamaModel: '',
  ollamaModelsList: [],
  userSettings: {},
  physicalDeck: null,
  readingSession: null,
  updatedAt: null,
};

const FETCH_TIMEOUT_MS = 30 * 1000;

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { timeout: FETCH_TIMEOUT_MS }, response => {
      if (response.statusCode < 200 || response.statusCode >= 300) {
        response.resume();
        reject(new Error(`Request for ${url} failed with status ${response.statusCode}`));
        return;
      }

      const expectedLength = Number(response.headers['content-length']);
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('aborted', () => reject(new Error(`Download of ${url} was interrupted`)));
      response.on('end', () => {
        const body = Buffer.concat(chunks);
        if (expectedLength && body.length !== expectedLength) {
          reject(new Error(`Download of ${url} was incomplete (${body.length} of ${expectedLength} bytes)`));
          return;
        }
        resolve(body);
      });
    });
    request.on('timeout', () => request.destroy(new Error(`Request for ${url} timed out`)));
    request.on('error', reject);
  });
}


function sentenceFromList(items, fallback) {
  const values = Array.isArray(items)
    ? items.map(item => String(item).trim()).filter(Boolean)
    : [];
  if (!values.length) return fallback;
  if (values.length === 1) return values[0];
  return `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`;
}

function generatedCardMeanings(card) {
  const keywords = Array.isArray(card.keywords) ? card.keywords.filter(Boolean) : [];
  const themes = sentenceFromList(keywords.slice(0, 4), card.name || 'this card');
  const cardLabel = card.name || 'This card';
  const suitContext = card.suit ? ` within the realm of ${card.suit}` : '';

  return {
    light: [
      `${cardLabel} invites ${themes}${suitContext}, showing where this energy can nourish growth, clarity, and aligned action.`,
      `In its upright light, this card asks you to trust the constructive expression of ${themes} and let it guide the next step.`,
    ],
    shadow: [
      `${cardLabel} reversed points to blocked or overextended ${themes}${suitContext}, revealing what needs care, boundaries, or release.`,
      `In shadow, this card asks you to notice where ${themes} may be distorted by fear, delay, avoidance, or imbalance.`,
    ],
  };
}

function normalizeMeaningList(value) {
  if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean);
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return [];
}

// Curated keywords and meanings (the repository's tarot-images.json) take priority over
// whatever the mirrored or generated asset cache holds, matched by name_short.
function loadCuratedMeanings() {
  try {
    const curated = JSON.parse(readFileSync(CURATED_MEANINGS_FILE, 'utf8'));
    return new Map((curated.cards || [])
      .filter(card => card && card.name_short && card.meanings)
      .map(card => [card.name_short, card]));
  } catch (error) {
    console.warn(`Curated tarot meanings not loaded from ${CURATED_MEANINGS_FILE}: ${error.message}`);
    return new Map();
  }
}

const curatedMeanings = loadCuratedMeanings();

function applyCuratedMeanings(card) {
  const curated = card && curatedMeanings.get(card.name_short);
  if (!curated) return card;
  return {
    ...card,
    keywords: Array.isArray(curated.keywords) ? curated.keywords : card.keywords,
    meanings: { ...(card.meanings || {}), ...curated.meanings },
  };
}

function enrichCardMeanings(rawCard) {
  const card = applyCuratedMeanings(rawCard);
  const generated = generatedCardMeanings(card);
  const meanings = card && typeof card.meanings === 'object' && card.meanings ? card.meanings : {};
  const light = normalizeMeaningList(meanings.light);
  const shadow = normalizeMeaningList(meanings.shadow);

  return {
    ...card,
    meanings: {
      ...meanings,
      light: light.length ? light : generated.light,
      shadow: shadow.length ? shadow : generated.shadow,
    },
  };
}

function enrichTarotJson(tarotJson) {
  return {
    ...tarotJson,
    cards: Array.isArray(tarotJson.cards) ? tarotJson.cards.map(enrichCardMeanings) : [],
  };
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function downloadAsset(relativePath, destinationPath) {
  const safeRelativePath = relativePath.split('/').map(encodeURIComponent).join('/');
  const payload = await fetchUrl(`${GITHUB_ASSET_BASE_URL}/${safeRelativePath}`);
  await writeFileAtomic(destinationPath, payload);
}

// Write to a temporary file and rename it into place, so an interrupted download
// never leaves a truncated file that later looks like a complete cached asset.
async function writeFileAtomic(destinationPath, payload) {
  await fs.mkdir(path.dirname(destinationPath), { recursive: true });
  const temporaryPath = `${destinationPath}.${process.pid}.tmp`;
  await fs.writeFile(temporaryPath, payload);
  await fs.rename(temporaryPath, destinationPath);
}

function getCardImageNames(tarotJson) {
  return [...new Set((tarotJson.cards || [])
    .map(card => card && card.img)
    .filter(imageName => typeof imageName === 'string' && imageName.trim()))];
}

async function cachedAssetsAreComplete() {
  if (!(await pathExists(TAROT_JSON_FILE))) return false;

  const rawTarotJson = JSON.parse(await fs.readFile(TAROT_JSON_FILE, 'utf8'));
  const tarotJson = enrichTarotJson(rawTarotJson);
  if (JSON.stringify(rawTarotJson.cards || []) !== JSON.stringify(tarotJson.cards)) {
    await fs.writeFile(TAROT_JSON_FILE, `${JSON.stringify(tarotJson, null, 2)}\n`, 'utf8');
  }
  const imageNames = getCardImageNames(tarotJson);
  if (!imageNames.length) return false;

  const missingImageChecks = await Promise.all(imageNames.map(async imageName => ({
    imageName,
    exists: await pathExists(path.join(ASSET_CARDS_DIR, imageName)),
  })));

  return missingImageChecks.every(check => check.exists);
}

// Download the card database and any card images not already cached.
// With forceAll (--refresh-assets) every image is downloaded again.
async function refreshTarotAssets({ forceAll = false } = {}) {
  console.log(`Refreshing tarot assets from ${GITHUB_ASSET_BASE_URL}`);
  const tarotJsonPayload = await fetchUrl(`${GITHUB_ASSET_BASE_URL}/tarot-images.json`);
  const tarotJson = enrichTarotJson(JSON.parse(tarotJsonPayload.toString('utf8')));
  const imageNames = getCardImageNames(tarotJson);

  await fs.mkdir(ASSET_CARDS_DIR, { recursive: true });
  await writeFileAtomic(TAROT_JSON_FILE, `${JSON.stringify(tarotJson, null, 2)}\n`);

  let downloaded = 0;
  for (const imageName of imageNames) {
    const imagePath = path.join(ASSET_CARDS_DIR, imageName);
    if (!forceAll && await pathExists(imagePath)) continue;
    await downloadAsset(`cards/${imageName}`, imagePath);
    downloaded += 1;
  }

  console.log(`Downloaded ${downloaded} of ${imageNames.length} tarot card images into ${ASSET_CACHE_DIR}`);
}

let assetCachePromise;
async function ensureTarotAssets() {
  if (!assetCachePromise) {
    assetCachePromise = (async () => {
      if (ASSET_REFRESH_REQUESTED || !(await cachedAssetsAreComplete())) {
        await refreshTarotAssets();
      }
    })().catch(error => {
      assetCachePromise = null;
      throw error;
    });
  }

  return assetCachePromise;
}

async function readState() {
  try {
    const content = await fs.readFile(STATE_FILE, 'utf8');
    return { ...defaultState, ...JSON.parse(content) };
  } catch (error) {
    if (error.code === 'ENOENT') return defaultState;
    throw error;
  }
}

async function writeState(state) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const nextState = { ...defaultState, ...state, updatedAt: new Date().toISOString() };
  await fs.writeFile(STATE_FILE, `${JSON.stringify(nextState, null, 2)}\n`, 'utf8');
  return nextState;
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', chunk => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error('Request body is too large'));
        request.destroy();
      }
    });
    request.on('end', () => resolve(body));
    request.on('error', reject);
  });
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(payload));
}

function sendError(response, statusCode, message) {
  sendJson(response, statusCode, { error: message });
}

async function serveStatic(request, response, pathname, root = ROOT) {
  const safePath = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  const filePath = path.normalize(path.join(root, safePath));
  const rootWithSeparator = root.endsWith(path.sep) ? root : `${root}${path.sep}`;

  if (filePath !== root && !filePath.startsWith(rootWithSeparator)) {
    sendError(response, 403, 'Forbidden');
    return;
  }

  try {
    const file = await fs.readFile(filePath);
    const headers = {
      'Content-Type': contentTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    };
    if (root === ASSET_CACHE_DIR) {
      headers['Cache-Control'] = 'public, max-age=604800, immutable';
    }
    response.writeHead(200, headers);
    response.end(request.method === 'HEAD' ? undefined : file);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') {
      sendError(response, 404, 'Not found');
      return;
    }
    console.error(error);
    sendError(response, 500, 'Unable to read requested file');
  }
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  try {
    if (url.pathname === '/api/state') {
      if (request.method === 'GET') {
        sendJson(response, 200, await readState());
        return;
      }

      if (request.method === 'PUT') {
        const body = await readRequestBody(request);
        const state = body ? JSON.parse(body) : {};
        sendJson(response, 200, await writeState(state));
        return;
      }

      sendError(response, 405, 'Method not allowed');
      return;
    }

    if (url.pathname.startsWith('/assets/')) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendError(response, 405, 'Method not allowed');
        return;
      }

      await ensureTarotAssets();
      await serveStatic(request, response, url.pathname.replace(/^\/assets/, '') || '/', ASSET_CACHE_DIR);
      return;
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendError(response, 405, 'Method not allowed');
      return;
    }

    await serveStatic(request, response, url.pathname);
  } catch (error) {
    console.error(error);
    sendError(response, 500, 'Unexpected server error');
  }
});

// Fill the asset cache as soon as the server starts so it can run offline from then on.
// If the network is not up yet (e.g. the container started first), keep retrying in
// the background with a growing delay, capped at ASSET_RETRY_MAX_MS.
const ASSET_RETRY_START_MS = 15 * 1000;
const ASSET_RETRY_MAX_MS = 10 * 60 * 1000;

function prepareAssetsAtStartup(delayMs = ASSET_RETRY_START_MS) {
  ensureTarotAssets()
    .then(() => console.log(`Tarot assets ready offline in ${ASSET_CACHE_DIR}`))
    .catch(error => {
      console.error(`Tarot assets not ready yet (${error.message}); retrying in ${Math.round(delayMs / 1000)} s.`);
      setTimeout(() => prepareAssetsAtStartup(Math.min(delayMs * 2, ASSET_RETRY_MAX_MS)), delayMs).unref();
    });
}

async function start() {
  if (ASSET_REFRESH_REQUESTED) {
    await refreshTarotAssets({ forceAll: true });
    console.log('Manual tarot asset refresh completed.');
    return;
  }

  prepareAssetsAtStartup();

  server.listen(PORT, () => {
    console.log(`Cosmic Tarot server listening at http://localhost:${PORT}`);
    console.log(`Persistent state file: ${STATE_FILE}`);
    console.log(`Tarot asset cache directory: ${ASSET_CACHE_DIR}`);
  });
}

start().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
