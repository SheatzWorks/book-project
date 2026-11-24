/**
 * Source of the on-device summarizer worker (Cactus Compute "Needle 3").
 *
 * The runtime is not bundled: exactly like Cactus' own in-browser sandbox
 * (cactuscompute.com/needle3/sandbox.html), the worker downloads the pinned
 * WASM runtime and the quantized model from Hugging Face on first use, caches
 * them in the Cache API, and instantiates the Emscripten module from the
 * fetched bytes. Keeping the source as a string lets us spawn it from a Blob
 * URL — a plain classic worker — so the bundler never has to understand
 * `importScripts` or the WASM glue.
 *
 * Protocol (worker -> main thread):
 *   { type: 'progress', stage: 'runtime' | 'model', got, total }
 *   { id, result, milliseconds?, error? }
 *
 * The model never writes free prose: it is an extraction engine that fills the
 * fields of one narrow tool. The worker composes readable sentences from the
 * extracted fragments (see extractFields / composeFields), so the caller
 * always gets prose.
 */
export const CACTUS_WORKER_SOURCE = `
'use strict';

// Pinned to the revisions the official Cactus browser sandbox ships with, so
// the runtime and the Needle 3 weights are known to work together.
var ENGINE_BASE = 'https://huggingface.co/Cactus-Compute/cactus/resolve/1a028f5a3972b67dd8d8752f882113d475e7ec4c/releases/4.0.0/wasm';
var MODEL_BASE = 'https://huggingface.co/Cactus-Compute/needle3/resolve/d6c7d6a2e9655505e0f8e23339356dd1705900eb';
var CACHE_NAME = 'bibliotheca-cactus-v1';
var CAPACITY = 1 << 18;

// Needle 3 is a function-calling, extraction model: it never writes free
// prose. It fills the fields of the declared tool with short phrases pulled
// from the supplied text. Seven short fields give it several chances to grab
// something useful even when the excerpt is thin, and extractFields below
// wraps whatever comes back into readable sentences. (No triggers: the pinned
// runtime does not honor them, and regexes in them risk a WASM abort.)
var TOOLS = '[{"name":"write_book_summary","description":"Record the summary of the book in short structured fields. Fill each field with 3 to 15 words drawn from the supplied text; leave a field empty when the text does not say it.","parameters":{"type":"object","properties":{"setting":{"type":"string","description":"Where and when the story takes place."},"characters":{"type":"string","description":"The main character or characters."},"opening":{"type":"string","description":"The situation at the start of the story."},"conflict":{"type":"string","description":"The central problem or opposition."},"turns":{"type":"string","description":"Key developments, as a list of short phrases separated by commas."},"themes":{"type":"string","description":"The ideas the story keeps returning to, as a list of short phrases separated by commas."},"ending":{"type":"string","description":"How it resolves, if the supplied text reaches the ending."}}}}]';

var engine = null;
var outputPtr = 0;
var loading = null;

function post(message) {
  self.postMessage(message);
}

// Tidy one extracted fragment: strip stray quotes/punctuation, collapse
// whitespace, and cap the length so a runaway field cannot drown the panel.
function cleanFragment(value) {
  var s = String(value == null ? '' : value).trim();
  if (!s) return '';
  s = s.replace(/^[\\u201C\\u201D\\u2018\\u2019"'.,;:!\\u2026\\s]+|[\\u201C\\u201D\\u2018\\u2019"'.,;:!\\u2026\\s]+$/g, '');
  s = s.replace(/\\s+/g, ' ').trim();
  if (s.length > 150) {
    var cut = s.slice(0, 150);
    var space = cut.lastIndexOf(' ');
    if (space > 60) cut = cut.slice(0, space);
    s = cut;
  }
  return s;
}

// The sentence order of the composed summary, and how each field is framed.
// Fragments are short phrases (3-15 words), so a colon or "opens with" keeps
// the grammar intact whether a field came back as a phrase or a clause.
var SENTENCES = [
  { key: 'setting', open: 'The story is set in ' },
  { key: 'characters', open: 'At its center: ' },
  { key: 'opening', open: 'The story opens with ' },
  { key: 'conflict', open: 'At the heart of it: ' },
  { key: 'turns', open: 'Along the way, ' },
  { key: 'themes', open: 'Beneath the surface: ' },
  { key: 'ending', open: 'In the end, ' }
];

var KNOWN = {};
for (var knownIndex = 0; knownIndex < SENTENCES.length; knownIndex++) {
  KNOWN[SENTENCES[knownIndex].key] = true;
}

// Collects the fields and leftover fragments from one model reply. Fragments
// are deduplicated by full text and by containment ("…the same line" next to
// "…the same line in his log" is the same detail), so a second pass can add
// coverage without repeating sentences.
function extractFields(raw) {
  var trimmed = String(raw || '').trim();
  var result = { fields: {}, spare: [], success: true, error: '', passthrough: '' };
  if (!trimmed) return result;
  if (trimmed.charAt(0) !== '{') {
    result.passthrough = trimmed;
    return result;
  }

  var parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    result.passthrough = trimmed;
    return result;
  }

  if (parsed.success === false) {
    result.success = false;
    result.error = String(parsed.error || '');
  }

  var calls = [];
  if (Array.isArray(parsed.function_calls)) calls = calls.concat(parsed.function_calls);
  if (Array.isArray(parsed.suppressed_calls)) calls = calls.concat(parsed.suppressed_calls);

  var usedList = [];
  function take(value) {
    var fragment = cleanFragment(value);
    if (!fragment) return '';
    var lower = fragment.toLowerCase();
    for (var u = 0; u < usedList.length; u++) {
      var other = usedList[u].toLowerCase();
      if (lower === other) return '';
      if (lower.length >= 8 && other.length >= 8 && (other.indexOf(lower) !== -1 || lower.indexOf(other) !== -1)) return '';
    }
    usedList.push(fragment);
    return fragment;
  }

  for (var i = 0; i < calls.length; i++) {
    var args = calls[i] && calls[i].arguments;
    if (typeof args === 'string') {
      var loose = take(args);
      if (loose) result.spare.push(loose);
      continue;
    }
    if (!args || typeof args !== 'object') continue;

    for (var key in args) {
      if (!Object.prototype.hasOwnProperty.call(args, key)) continue;
      if (!KNOWN[key]) {
        var extra = take(args[key]);
        if (extra) result.spare.push(extra);
        continue;
      }
      if (result.fields[key] !== undefined) continue;
      var fragment = take(args[key]);
      if (fragment) result.fields[key] = fragment;
    }
  }

  return result;
}

// Wraps the extracted fields in readable sentences, in narrative order. When
// no known field came back, the leftover fragments are stitched together.
function composeFields(result) {
  if (result.passthrough) return result.passthrough;

  var sentences = [];
  for (var s = 0; s < SENTENCES.length; s++) {
    var spec = SENTENCES[s];
    var value = result.fields[spec.key];
    if (value) sentences.push(spec.open + value + '.');
  }
  if (sentences.length) return sentences.join(' ');
  if (result.spare.length) return result.spare.join('; ') + '.';
  return '';
}

// Combines two passes: the first reply's fields win, the second fills gaps,
// and leftover fragments are appended without repeating a detail.
function mergeFields(first, second) {
  var out = {
    fields: {},
    spare: [],
    success: first.success !== false,
    error: first.error || second.error || '',
    passthrough: first.passthrough || second.passthrough
  };
  var key;
  for (key in first.fields) out.fields[key] = first.fields[key];
  for (key in second.fields) {
    if (out.fields[key] === undefined) out.fields[key] = second.fields[key];
  }

  out.spare = first.spare.slice();
  for (var i = 0; i < second.spare.length; i++) {
    var candidate = second.spare[i];
    var lower = candidate.toLowerCase();
    var duplicate = false;
    for (var j = 0; j < out.spare.length; j++) {
      var other = out.spare[j].toLowerCase();
      if (lower === other || (lower.length >= 8 && other.length >= 8 && (other.indexOf(lower) !== -1 || lower.indexOf(other) !== -1))) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) out.spare.push(candidate);
  }
  return out;
}

async function readCache(url) {
  try {
    var cache = await caches.open(CACHE_NAME);
    var hit = await cache.match(url);
    if (!hit) return null;
    return new Uint8Array(await hit.arrayBuffer());
  } catch (err) {
    return null;
  }
}

async function writeCache(url, bytes) {
  try {
    var cache = await caches.open(CACHE_NAME);
    await cache.put(url, new Response(bytes));
  } catch (err) {
    // Cache API unavailable (private mode / quota) — the model simply
    // downloads again next time.
  }
}

async function download(url, stage) {
  var cached = await readCache(url);
  if (cached) {
    post({ type: 'progress', stage: stage, got: cached.length, total: cached.length });
    return cached;
  }

  var response = await fetch(url);
  if (!response.ok) throw new Error('Download failed (' + response.status + ')');

  var total = Number(response.headers.get('Content-Length')) || 0;
  var bytes;
  if (response.body) {
    var reader = response.body.getReader();
    var chunks = [];
    var received = 0;
    for (;;) {
      var part = await reader.read();
      if (part.done) break;
      chunks.push(part.value);
      received += part.value.length;
      post({ type: 'progress', stage: stage, got: received, total: total });
    }
    bytes = new Uint8Array(received);
    var offset = 0;
    for (var i = 0; i < chunks.length; i++) {
      bytes.set(chunks[i], offset);
      offset += chunks[i].length;
    }
  } else {
    bytes = new Uint8Array(await response.arrayBuffer());
  }

  await writeCache(url, bytes);
  return bytes;
}

function loadRuntime() {
  if (engine) return Promise.resolve(engine);
  if (loading) return loading;
  loading = (async function () {
    var pair = await Promise.all([
      download(ENGINE_BASE + '/cactus.js', 'runtime'),
      download(ENGINE_BASE + '/cactus.wasm', 'runtime')
    ]);
    var glue = pair[0];
    var wasm = pair[1];
    var blobUrl = URL.createObjectURL(new Blob([glue], { type: 'text/javascript' }));
    try {
      importScripts(blobUrl);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
    if (typeof self.createCactus !== 'function') {
      throw new Error('The on-device runtime could not start.');
    }
    var module = await self.createCactus({ wasmBinary: wasm });
    // This build ships without pthreads (the page is not cross-origin
    // isolated, so there is no SharedArrayBuffer anyway); the runtime is
    // single-threaded, and the official sandbox never touches thread counts.
    engine = module;
    return module;
  })();
  loading.catch(function () { loading = null; });
  return loading;
}

async function loadModel() {
  var module = await loadRuntime();
  if (outputPtr) return module;

  var bytes = await download(MODEL_BASE + '/needle3.cact', 'model');
  var pointer = module._malloc(bytes.length);
  if (!pointer) throw new Error('The summarizer model exceeds the memory this tab can allocate.');
  module.HEAPU8.set(bytes, pointer);
  if (module._cactus_load(pointer, BigInt(bytes.length)) < 0) {
    module._free(pointer);
    throw new Error('The summarizer model could not be loaded.');
  }

  outputPtr = module._malloc(CAPACITY);
  if (!outputPtr) throw new Error('Insufficient browser memory for the summary buffer.');

  var init = module.ccall(
    'cactus_init',
    'number',
    ['string', 'string', 'number'],
    [
      'You are the on-device summarizer for a book reader. Fill the write_book_summary fields with short concrete phrases, 3 to 15 words each, drawn from the supplied text. Never invent anything the text does not say; leave a field empty when the text does not cover it. No complete sentences, no quotation marks, no headings.',
      TOOLS,
      0
    ]
  );
  if (Number(init) < 0) throw new Error('The summarizer could not initialize.');
  return module;
}

async function handle(event) {
  var data = event.data || {};
  try {
    if (data.type === 'load') {
      await loadModel();
      post({ id: data.id, result: true });
      return;
    }

    if (data.type === 'summarize') {
      var module = await loadModel();
      var started = performance.now();
      var prompt = String(data.prompt || '');
      var maxNew = Number(data.maxNewTokens) || 384;

      var code = module.ccall(
        'cactus_complete',
        'number',
        ['string', 'number', 'number', 'number', 'number', 'number'],
        [prompt, 0, 0, maxNew, outputPtr, CAPACITY]
      );
      if (code < 0) throw new Error('The summary could not be generated.');

      var first = extractFields(module.UTF8ToString(outputPtr));
      var text = composeFields(first);

      // The model samples, and one pass can land on a single field. A second
      // pass with a fresh conversation and a plainer instruction usually
      // reaches details the first pass missed; the two are merged so the
      // caller gets the fullest honest summary of the two.
      var filled = 0;
      for (var fieldKey in first.fields) filled++;
      if (filled < 2) {
        if (engine) engine._cactus_reset();
        var retry = module.ccall(
          'cactus_complete',
          'number',
          ['string', 'number', 'number', 'number', 'number', 'number'],
          ['Record the summary fields for this text.\\n\\n' + prompt, 0, 0, maxNew, outputPtr, CAPACITY]
        );
        if (retry >= 0) {
          var merged = composeFields(mergeFields(first, extractFields(module.UTF8ToString(outputPtr))));
          if (merged.length > text.length) text = merged;
        }
      }

      if (!text && first.success === false) {
        throw new Error(first.error || 'The on-device model declined to summarize this volume.');
      }
      post({
        id: data.id,
        result: text,
        milliseconds: performance.now() - started
      });
      return;
    }

    if (data.type === 'reset') {
      if (engine) engine._cactus_reset();
      post({ id: data.id, result: true });
      return;
    }

    throw new Error('Unknown request');
  } catch (err) {
    post({ id: data.id, error: err && err.message ? err.message : String(err) });
  }
}

self.onmessage = function (event) {
  void handle(event);
};
`;
