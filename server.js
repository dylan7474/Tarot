const http = require('node:http');
const https = require('node:https');
const { promises: fs, readFileSync } = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 8000);

// Bump APP_VERSION with every release (and APP_VERSION in index.html to match).
const APP_VERSION = '1.8.4';
// deploy.sh writes build-info.json (git commit + build time) into the image.
const BUILD_INFO = (() => {
  try {
    return JSON.parse(readFileSync(path.join(__dirname, 'build-info.json'), 'utf8'));
  } catch (error) {
    return { commit: 'dev', builtAt: null };
  }
})();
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
  openrouterApiKey: '',
  openrouterModel: 'nvidia/nemotron-3.5-super-vl:free',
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
// whatever the mirrored or generated asset cache holds. Cards are matched by name, because
// the mirrored GitHub data and the generated data use different ids and image names.
function curatedKey(name) {
  return String(name || '').trim().toLowerCase();
}

function loadCuratedMeanings() {
  try {
    const curated = JSON.parse(readFileSync(CURATED_MEANINGS_FILE, 'utf8'));
    return new Map((curated.cards || [])
      .filter(card => card && card.name && card.meanings)
      .map(card => [curatedKey(card.name), card]));
  } catch (error) {
    console.warn(`Curated tarot meanings not loaded from ${CURATED_MEANINGS_FILE}: ${error.message}`);
    return new Map();
  }
}

const curatedMeanings = loadCuratedMeanings();

function applyCuratedMeanings(card) {
  const curated = card && curatedMeanings.get(curatedKey(card.name));
  if (!curated) return card;
  return {
    ...card,
    keywords: Array.isArray(curated.keywords) ? curated.keywords : card.keywords,
    meanings: { ...(card.meanings || {}), ...curated.meanings },
    ...(curated.imagery ? { imagery: curated.imagery } : {}),
    ...(curated.advice ? { advice: curated.advice } : {}),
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
let temporaryFileCounter = 0;

async function writeFileAtomic(destinationPath, payload) {
  await fs.mkdir(path.dirname(destinationPath), { recursive: true });
  temporaryFileCounter += 1;
  const temporaryPath = `${destinationPath}.${process.pid}.${temporaryFileCounter}.tmp`;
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

// API keys stay on the server: browsers only learn whether one is saved.
// Every page sends its whole copy of the settings, deck included. A page left open on another device
// still holds an older deck, so keep whichever deck was saved last: a stale page never puts it back.
function newerDeck(incoming, current) {
  const savedAt = deck => (deck && typeof deck === 'object' && Date.parse(deck.updatedAt)) || 0;
  if (!incoming || typeof incoming !== 'object') return current ?? null;
  return savedAt(incoming) >= savedAt(current) ? incoming : current;
}

function publicState(state) {
  const { geminiApiKey, openrouterApiKey, ...rest } = state;
  return { ...rest, geminiKeySet: Boolean(geminiApiKey), openrouterKeySet: Boolean(openrouterApiKey) };
}

// Small JSON client for the AI relay (http for Ollama, https for Gemini and OpenRouter).
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 5 * 60 * 1000);
const OPENROUTER_BASE_URL = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');

function requestJson(url, { method = 'GET', body, headers = {}, timeoutMs = 30 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const client = target.protocol === 'https:' ? https : target.protocol === 'http:' ? http : null;
    if (!client) {
      reject(new Error(`Unsupported address: ${url}`));
      return;
    }
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const request = client.request(target, {
      method,
      timeout: timeoutMs,
      headers: payload ? { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : headers,
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          const detail = data && (data.error?.message || data.error) ? `: ${data.error?.message || data.error}` : '';
          const failure = new Error(`${target.host} answered ${response.statusCode}${detail}`);
          failure.statusCode = response.statusCode;
          failure.raw = String(data?.error?.metadata?.raw || '').slice(0, 300);
          reject(failure);
          return;
        }
        resolve(data);
      });
    });
    request.on('timeout', () => request.destroy(new Error(`${target.host} did not answer in time`)));
    request.on('error', reject);
    if (payload) request.write(payload);
    request.end();
  });
}

function describeError(error) {
  if (error && error.message) return error.message;
  const code = error && (error.code || error.errors?.[0]?.code);
  return code === 'ECONNREFUSED' ? 'connection refused (is Ollama running at that address?)' : String(code || error);
}

function cleanOllamaAddress(address) {
  const value = String(address || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/]+$/i.test(value)) throw new Error('Ollama address must look like http://host:11434');
  return value;
}

// Only free models are allowed, so a changed setting can never run up a bill.
async function generateOpenRouterReading(state, { system, prompt }) {
  if (!state.openrouterApiKey) throw new Error('No OpenRouter API key saved. Add one in AI Setup.');
  const model = String(state.openrouterModel || defaultState.openrouterModel);
  if (!model.endsWith(':free')) throw new Error(`${model} is not a free model. Choose a free one in AI Setup.`);

  const send = async messages => {
    const result = await requestJson(`${OPENROUTER_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${state.openrouterApiKey}` },
      body: { model, messages },
      timeoutMs: AI_TIMEOUT_MS,
    });
    // OpenRouter can report a provider failure inside a successful reply.
    if (result?.error) {
      const failure = new Error(result.error.message || 'OpenRouter reported an error');
      failure.statusCode = Number(result.error.code) || undefined;
      failure.raw = String(result.error.metadata?.raw || '').slice(0, 300);
      throw failure;
    }
    return result?.choices?.[0]?.message?.content;
  };

  try {
    try {
      return await send([{ role: 'system', content: system }, { role: 'user', content: prompt }]);
    } catch (error) {
      // Some providers refuse a separate system message; send the instructions with the question instead.
      if (error.statusCode !== 400 || !/(system|developer).{0,20}(instruction|message|role|prompt)/i.test(`${error.message} ${error.raw}`)) throw error;
      return await send([{ role: 'user', content: `${system}\n\n${prompt}` }]);
    }
  } catch (error) {
    let message = error.raw ? `${describeError(error)} (${error.raw})` : describeError(error);
    if (error.statusCode === 429) {
      message += '. The free model is busy or the free request limit is used up. Wait and try again, or choose another free model in AI Setup.';
    } else if (error.statusCode === 404) {
      message += '. This model may no longer be available, or your OpenRouter privacy settings may exclude it. Check those settings or choose another free model in AI Setup.';
    }
    throw new Error(message);
  }
}

async function listFreeOpenRouterModels() {
  const data = await requestJson(`${OPENROUTER_BASE_URL}/models`, { timeoutMs: 15 * 1000 });
  const today = new Date().toISOString().slice(0, 10);
  return (data?.data || [])
    .filter(model => String(model.id).endsWith(':free'))
    .filter(model => !model.expiration_date || String(model.expiration_date).slice(0, 10) >= today)
    .map(model => ({ id: model.id, name: model.name || model.id }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function generateAiReading({ system, prompt }) {
  const state = await readState();
  if (state.aiProvider === 'ollama') {
    if (!state.ollamaModel) throw new Error('No Ollama model selected. Choose one in AI Setup.');
    const address = cleanOllamaAddress(state.ollamaAddress);
    try {
      const result = await requestJson(`${address}/api/generate`, {
        method: 'POST',
        body: { model: state.ollamaModel, system, prompt, stream: false },
        timeoutMs: AI_TIMEOUT_MS,
      });
      return result && result.response;
    } catch (error) {
      if (/\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(`${address}/`)) {
        throw new Error(`${describeError(error)}. The Ollama address is ${address}, but to this server "localhost" means the server itself. In AI Setup, use the Ollama machine's LAN address (or http://host.docker.internal:11434 if Ollama runs on the Docker host).`);
      }
      throw error;
    }
  }

  if (state.aiProvider === 'openrouter') return generateOpenRouterReading(state, { system, prompt });

  if (!state.geminiApiKey) throw new Error('No Gemini API key saved. Add one in AI Setup.');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(state.geminiApiKey)}`;
  const result = await requestJson(url, {
    method: 'POST',
    body: { contents: [{ parts: [{ text: prompt }] }], systemInstruction: { parts: [{ text: system }] } },
    timeoutMs: AI_TIMEOUT_MS,
  });
  return result?.candidates?.[0]?.content?.parts?.[0]?.text;
}

// Older versions could leave a valid JSON document followed by leftover bytes when saves
// overlapped. Recover the valid part, keep a copy of the damaged file, and carry on.
function parseStateWithRecovery(content) {
  try {
    return { state: JSON.parse(content), recovered: false };
  } catch (error) {
    const match = /position (\d+)/.exec(error.message);
    if (match) {
      try {
        return { state: JSON.parse(content.slice(0, Number(match[1]))), recovered: true };
      } catch (innerError) {
        // fall through
      }
    }
    return { state: null, recovered: true };
  }
}

async function readState() {
  let content;
  try {
    content = await fs.readFile(STATE_FILE, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { ...defaultState };
    throw error;
  }

  const { state, recovered } = parseStateWithRecovery(content);
  if (recovered) {
    const backupPath = `${STATE_FILE}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    await fs.writeFile(backupPath, content).catch(() => {});
    console.warn(`State file was damaged; ${state ? 'recovered its valid part' : 'starting from defaults'} (copy kept at ${backupPath}).`);
    const repaired = { ...defaultState, ...(state || {}) };
    await writeFileAtomic(STATE_FILE, `${JSON.stringify(repaired, null, 2)}\n`);
    return repaired;
  }
  return { ...defaultState, ...state };
}

async function writeState(state) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const nextState = { ...defaultState, ...state, updatedAt: new Date().toISOString() };
  await writeFileAtomic(STATE_FILE, `${JSON.stringify(nextState, null, 2)}\n`);
  return nextState;
}

// The page saves on every keystroke, so run each read-modify-write of the state one at a time.
let stateQueue = Promise.resolve();
function withStateLock(task) {
  const run = stateQueue.then(task, task);
  stateQueue = run.catch(() => {});
  return run;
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
      // Card artwork never changes, but the card database does (curated meanings),
      // so browsers must check for a newer copy of the JSON on every load.
      headers['Cache-Control'] = path.extname(filePath).toLowerCase() === '.json'
        ? 'no-cache'
        : 'public, max-age=604800, immutable';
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
    if (url.pathname === '/api/version') {
      sendJson(response, 200, { version: APP_VERSION, ...BUILD_INFO });
      return;
    }

    if (url.pathname === '/api/state') {
      if (request.method === 'GET') {
        sendJson(response, 200, publicState(await withStateLock(readState)));
        return;
      }

      if (request.method === 'PUT') {
        const body = await readRequestBody(request);
        const { geminiApiKey, geminiKeySet, openrouterApiKey, openrouterKeySet, ...incoming } = body ? JSON.parse(body) : {};
        // Keys are only changed through their own routes, never by a settings sync.
        const saved = await withStateLock(async () => {
          const current = await readState();
          return writeState({ ...incoming, physicalDeck: newerDeck(incoming.physicalDeck, current.physicalDeck), geminiApiKey: current.geminiApiKey, openrouterApiKey: current.openrouterApiKey });
        });
        sendJson(response, 200, publicState(saved));
        return;
      }

      sendError(response, 405, 'Method not allowed');
      return;
    }

    if (url.pathname === '/api/gemini-key' || url.pathname === '/api/openrouter-key') {
      if (request.method !== 'PUT') {
        sendError(response, 405, 'Method not allowed');
        return;
      }
      const body = await readRequestBody(request);
      const { key } = body ? JSON.parse(body) : {};
      const keyField = url.pathname === '/api/gemini-key' ? 'geminiApiKey' : 'openrouterApiKey';
      const saved = await withStateLock(async () => {
        const current = await readState();
        return writeState({ ...current, [keyField]: typeof key === 'string' ? key.trim() : '' });
      });
      sendJson(response, 200, publicState(saved));
      return;
    }

    if (url.pathname === '/api/openrouter/models') {
      if (request.method !== 'GET') {
        sendError(response, 405, 'Method not allowed');
        return;
      }
      try {
        sendJson(response, 200, { models: await listFreeOpenRouterModels() });
      } catch (error) {
        sendJson(response, 424, { error: describeError(error) });
      }
      return;
    }

    if (url.pathname === '/api/ollama/models') {
      if (request.method !== 'GET') {
        sendError(response, 405, 'Method not allowed');
        return;
      }
      try {
        const address = cleanOllamaAddress(url.searchParams.get('address') || (await readState()).ollamaAddress);
        const data = await requestJson(`${address}/api/tags`, { timeoutMs: 10 * 1000 });
        sendJson(response, 200, { models: (data && data.models) || [] });
      } catch (error) {
        sendJson(response, 424, { error: describeError(error) }); // not 502: proxies such as Cloudflare replace 502 bodies with their own page
      }
      return;
    }

    if (url.pathname === '/api/ai/generate') {
      if (request.method !== 'POST') {
        sendError(response, 405, 'Method not allowed');
        return;
      }
      const body = await readRequestBody(request);
      const { system, prompt } = body ? JSON.parse(body) : {};
      if (typeof prompt !== 'string' || !prompt.trim()) {
        sendJson(response, 400, { error: 'A prompt is required' });
        return;
      }
      try {
        const text = await generateAiReading({ system: String(system || ''), prompt });
        if (!text) throw new Error('The AI provider returned no text');
        sendJson(response, 200, { text });
      } catch (error) {
        console.error(`AI reading failed: ${describeError(error)}`);
        sendJson(response, 424, { error: describeError(error) }); // not 502: proxies such as Cloudflare replace 502 bodies with their own page
      }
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
    console.log(`Cosmic Tarot v${APP_VERSION} (${BUILD_INFO.commit}) listening at http://localhost:${PORT}`);
    console.log(`Persistent state file: ${STATE_FILE}`);
    console.log(`Tarot asset cache directory: ${ASSET_CACHE_DIR}`);
  });
}

start().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
