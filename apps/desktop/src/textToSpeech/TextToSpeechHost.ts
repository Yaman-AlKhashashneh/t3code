/* oxlint-disable t3code/no-global-process-runtime -- A utility process entry with no Effect runtime. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers, effecttsgo/global-fetch, effecttsgo/global-date -- This Electron utility process runs outside an Effect runtime.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeStream from "node:stream";
import * as NodeStreamPromises from "node:stream/promises";
import type * as NodeStreamWeb from "node:stream/web";

import { env as transformersEnv } from "@huggingface/transformers";
import type {
  TextToSpeechConfig,
  TextToSpeechConfigPatch,
  TextToSpeechKokoroModel,
  TextToSpeechModelStatus,
  TextToSpeechRequest,
  TextToSpeechResponse,
  TextToSpeechState,
} from "@t3tools/contracts/ipc";
import type { MessagePortMain } from "electron";
import { KokoroTTS } from "kokoro-js";

const REPO = "onnx-community/Kokoro-82M-v1.0-ONNX";
const REVISION = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const VOICE = "af_heart";
const IDLE_UNLOAD_MS = 5 * 60_000;
const API_TIMEOUT_MS = 60_000;

interface ModelFile {
  readonly path: string;
  readonly size: number;
  readonly sha256: string;
}

const SHARED_FILES: readonly ModelFile[] = [
  {
    path: "config.json",
    size: 44,
    sha256: "df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f",
  },
  {
    path: "tokenizer.json",
    size: 3497,
    sha256: "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34",
  },
  {
    path: "tokenizer_config.json",
    size: 113,
    sha256: "be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20",
  },
];

const MODELS: Record<TextToSpeechKokoroModel, { dtype: "fp32" | "q8"; file: ModelFile }> = {
  large: {
    dtype: "fp32",
    file: {
      path: "onnx/model.onnx",
      size: 325_532_232,
      sha256: "8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb",
    },
  },
  small: {
    dtype: "q8",
    file: {
      path: "onnx/model_quantized.onnx",
      size: 92_361_116,
      sha256: "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478",
    },
  },
};

const DEFAULT_CONFIG = {
  engine: "kokoro",
  kokoroModel: "large",
  useGpu: true,
  speed: 1,
  gpuFailed: false,
  api: { baseUrl: "", model: "", voice: "", apiKey: "" },
} as const;

type StoredConfig = Omit<TextToSpeechConfig, "api"> & {
  readonly api: { baseUrl: string; model: string; voice: string; apiKey: string };
};

const root = process.env.T3CODE_TEXT_TO_SPEECH_DIR;
if (!root) throw new Error("T3CODE_TEXT_TO_SPEECH_DIR is required");
// transformers.js resolves `<localModelPath>/<repo>/<file>`.
const modelsRoot = NodePath.join(root, "models");
const modelDir = NodePath.join(modelsRoot, REPO);
const configPath = NodePath.join(root, "config.json");

transformersEnv.localModelPath = modelsRoot;
transformersEnv.allowLocalModels = true;
transformersEnv.allowRemoteModels = false;
transformersEnv.useFSCache = false;

try {
  // Playback stalls if synthesis waits behind other work on a busy machine.
  NodeOS.setPriority(NodeOS.constants.priority.PRIORITY_ABOVE_NORMAL);
} catch {}

const ports = new Set<MessagePortMain>();
const downloads = new Map<
  TextToSpeechKokoroModel,
  { abort: AbortController; downloaded: number }
>();
const downloadErrors = new Map<TextToSpeechKokoroModel, string>();
let installed: Record<TextToSpeechKokoroModel, boolean> = { large: false, small: false };
let config: StoredConfig = readConfig();
let device: TextToSpeechState["device"] = null;

function readConfig(): StoredConfig {
  try {
    const raw = JSON.parse(NodeFS.readFileSync(configPath, "utf8")) as Partial<StoredConfig>;
    return { ...DEFAULT_CONFIG, ...raw, api: { ...DEFAULT_CONFIG.api, ...raw.api } };
  } catch {
    return { ...DEFAULT_CONFIG, api: { ...DEFAULT_CONFIG.api } };
  }
}

async function writeConfig() {
  await NodeFSP.mkdir(root!, { recursive: true });
  // The file holds the API key, so keep it readable by this user only.
  await NodeFSP.writeFile(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
}

function snapshot(): TextToSpeechState {
  const { apiKey, ...api } = config.api;
  const models = (Object.keys(MODELS) as TextToSpeechKokoroModel[]).map(
    (model): TextToSpeechModelStatus => {
      const size = MODELS[model].file.size + SHARED_FILES.reduce((sum, file) => sum + file.size, 0);
      const download = downloads.get(model);
      const error = downloadErrors.get(model);
      if (download) return { model, size, state: "downloading", downloaded: download.downloaded };
      return {
        model,
        size,
        state: installed[model] ? "installed" : "missing",
        ...(error ? { error } : {}),
      };
    },
  );
  return { config: { ...config, api: { ...api, hasApiKey: apiKey.length > 0 } }, models, device };
}

function post(port: MessagePortMain, message: TextToSpeechResponse) {
  try {
    port.postMessage(message);
  } catch {
    // A renderer that reloaded leaves its port behind.
    ports.delete(port);
  }
}

function broadcast() {
  const state = snapshot();
  for (const port of ports) post(port, { type: "state", state });
}

async function fileMatches(file: ModelFile) {
  const stat = await NodeFSP.stat(NodePath.join(modelDir, file.path)).catch(() => null);
  return stat?.size === file.size;
}

async function refreshInstalled() {
  const shared = (await Promise.all(SHARED_FILES.map(fileMatches))).every(Boolean);
  installed = {
    large: shared && (await fileMatches(MODELS.large.file)),
    small: shared && (await fileMatches(MODELS.small.file)),
  };
}

async function downloadFile(
  file: ModelFile,
  signal: AbortSignal,
  onBytes: (count: number) => void,
) {
  const target = NodePath.join(modelDir, file.path);
  if (await fileMatches(file)) return onBytes(file.size);
  await NodeFSP.mkdir(NodePath.dirname(target), { recursive: true });
  const response = await fetch(`https://huggingface.co/${REPO}/resolve/${REVISION}/${file.path}`, {
    signal,
  });
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);
  const partial = `${target}.partial`;
  const hash = NodeCrypto.createHash("sha256");
  let received = 0;
  const body = NodeStream.Readable.fromWeb(
    response.body as NodeStreamWeb.ReadableStream<Uint8Array>,
  );
  body.on("data", (chunk: Buffer) => {
    hash.update(chunk);
    received += chunk.length;
    onBytes(chunk.length);
  });
  await NodeStreamPromises.pipeline(body, NodeFS.createWriteStream(partial));
  if (received !== file.size || hash.digest("hex") !== file.sha256) {
    await NodeFSP.rm(partial, { force: true });
    throw new Error("Downloaded file failed verification");
  }
  await NodeFSP.rename(partial, target);
}

async function download(model: TextToSpeechKokoroModel) {
  if (downloads.has(model)) return;
  const entry = { abort: new AbortController(), downloaded: 0 };
  downloads.set(model, entry);
  downloadErrors.delete(model);
  broadcast();
  let lastBroadcast = 0;
  try {
    for (const file of [...SHARED_FILES, MODELS[model].file]) {
      await downloadFile(file, entry.abort.signal, (count) => {
        entry.downloaded += count;
        // Progress is for a bar; a few updates a second is plenty.
        if (Date.now() - lastBroadcast > 250) {
          lastBroadcast = Date.now();
          broadcast();
        }
      });
    }
  } catch (error) {
    if (!entry.abort.signal.aborted) downloadErrors.set(model, errorMessage(error));
  } finally {
    downloads.delete(model);
    await refreshInstalled();
    broadcast();
  }
}

async function remove(model: TextToSpeechKokoroModel) {
  downloads.get(model)?.abort.abort();
  if (loaded?.model === model) await unload();
  await NodeFSP.rm(NodePath.join(modelDir, MODELS[model].file.path), { force: true });
  const other = model === "large" ? "small" : "large";
  if (!installed[other]) await NodeFSP.rm(modelsRoot, { recursive: true, force: true });
  await refreshInstalled();
  broadcast();
}

let loaded: { model: TextToSpeechKokoroModel; gpu: boolean; tts: KokoroTTS } | null = null;
let loading: Promise<KokoroTTS> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

async function unload() {
  const current = loaded;
  loaded = null;
  loading = null;
  if (current) await current.tts.model.dispose().catch(() => undefined);
}

async function loadKokoro(): Promise<KokoroTTS> {
  const model = config.kokoroModel;
  const gpu = config.useGpu && process.platform === "win32" && !config.gpuFailed;
  if (loaded && loaded.model === model && loaded.gpu === gpu) return loaded.tts;
  if (loading) return loading;
  loading = (async () => {
    await unload();
    if (!installed[model]) throw new Error("The Kokoro model is not downloaded");
    const { dtype } = MODELS[model];
    if (gpu) {
      try {
        const tts = await KokoroTTS.from_pretrained(REPO, { dtype, device: "dml" as "cpu" });
        // Some GPU drivers load the model but fail on its first run; find out now.
        await tts.generate("Ready.", { voice: VOICE });
        loaded = { model, gpu: true, tts };
        device = "gpu";
        return tts;
      } catch {
        config = { ...config, gpuFailed: true };
        await writeConfig();
      }
    }
    const tts = await KokoroTTS.from_pretrained(REPO, { dtype, device: "cpu" });
    loaded = { model, gpu: false, tts };
    device = "cpu";
    return tts;
  })();
  try {
    return await loading;
  } finally {
    loading = null;
    broadcast();
  }
}

async function synthesizeWithApi(text: string): Promise<Uint8Array> {
  const { baseUrl, model, voice, apiKey } = config.api;
  if (!baseUrl) throw new Error("Set the text-to-speech server URL in Settings");
  const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/audio/speech`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      input: text,
      response_format: "wav",
      ...(model ? { model } : {}),
      ...(voice ? { voice } : {}),
    }),
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    throw new Error(`Server answered ${response.status}${detail ? `: ${detail}` : ""}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

const cancelled = new Set<number>();
let queue = Promise.resolve();

// Speed is a playback setting in the renderer; audio is always made at normal speed.
function synthesize(port: MessagePortMain, id: number, text: string) {
  queue = queue.then(async () => {
    if (cancelled.delete(id)) return;
    if (idleTimer) clearTimeout(idleTimer);
    try {
      if (config.engine === "api") {
        const bytes = await synthesizeWithApi(text);
        if (!cancelled.delete(id)) post(port, { type: "encoded-audio", id, bytes });
      } else {
        const tts = await loadKokoro();
        const audio = await tts.generate(text, { voice: VOICE });
        if (!cancelled.delete(id)) {
          post(port, { type: "audio", id, pcm: audio.audio, sampleRate: audio.sampling_rate });
        }
      }
    } catch (error) {
      if (!cancelled.delete(id)) post(port, { type: "error", id, message: errorMessage(error) });
    } finally {
      idleTimer = setTimeout(() => void unload(), IDLE_UNLOAD_MS);
    }
  });
}

function isHttpUrl(value: string) {
  const url = URL.parse(value);
  return url !== null && (url.protocol === "http:" || url.protocol === "https:");
}

async function configure(patch: TextToSpeechConfigPatch) {
  const api = { ...config.api };
  if (patch.api?.baseUrl !== undefined) {
    const baseUrl = patch.api.baseUrl.trim();
    if (baseUrl === "" || isHttpUrl(baseUrl)) api.baseUrl = baseUrl;
  }
  if (patch.api?.model !== undefined) api.model = patch.api.model.trim().slice(0, 200);
  if (patch.api?.voice !== undefined) api.voice = patch.api.voice.trim().slice(0, 200);
  if (patch.api?.apiKey !== undefined) api.apiKey = patch.api.apiKey.trim().slice(0, 4096);
  config = {
    engine: patch.engine === "api" || patch.engine === "kokoro" ? patch.engine : config.engine,
    kokoroModel:
      patch.kokoroModel === "large" || patch.kokoroModel === "small"
        ? patch.kokoroModel
        : config.kokoroModel,
    useGpu: typeof patch.useGpu === "boolean" ? patch.useGpu : config.useGpu,
    speed:
      typeof patch.speed === "number" && Number.isFinite(patch.speed)
        ? Math.min(2, Math.max(0.5, patch.speed))
        : config.speed,
    gpuFailed: patch.useGpu === true ? false : config.gpuFailed,
    api,
  };
  await writeConfig();
  broadcast();
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function handle(port: MessagePortMain, message: TextToSpeechRequest) {
  switch (message.type) {
    case "configure":
      return void configure(message.patch);
    case "download":
      if (message.model in MODELS) void download(message.model);
      return;
    case "cancel-download":
      downloads.get(message.model)?.abort.abort();
      return;
    case "remove":
      if (message.model in MODELS) void remove(message.model);
      return;
    case "synthesize":
      if (typeof message.text === "string" && message.text.length <= 4000) {
        synthesize(port, message.id, message.text);
      }
      return;
    case "cancel":
      for (const id of message.ids) cancelled.add(id);
      return;
  }
}

process.parentPort.on("message", (event) => {
  const [port] = event.ports;
  if (!port) return;
  ports.add(port);
  port.on("message", (portEvent) => handle(port, portEvent.data as TextToSpeechRequest));
  port.on("close", () => ports.delete(port));
  port.start();
  post(port, { type: "state", state: snapshot() });
});

void refreshInstalled().then(broadcast);
