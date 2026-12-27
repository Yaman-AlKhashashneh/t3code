import {
  TEXT_TO_SPEECH_PORT_MESSAGE,
  type TextToSpeechRequest,
  type TextToSpeechResponse,
  type TextToSpeechState,
} from "@t3tools/contracts/ipc";
import { useSyncExternalStore } from "react";

type AudioListener = (message: Exclude<TextToSpeechResponse, { type: "state" }>) => void;

let port: MessagePort | null = null;
let connecting: Promise<MessagePort | null> | null = null;
let state: TextToSpeechState | null = null;
const stateListeners = new Set<() => void>();
const audioListeners = new Set<AudioListener>();

function receive(message: TextToSpeechResponse) {
  if (message.type === "state") {
    state = message.state;
    for (const listener of stateListeners) listener();
    return;
  }
  for (const listener of audioListeners) listener(message);
}

function connect(): Promise<MessagePort | null> {
  if (port) return Promise.resolve(port);
  const bridge = window.desktopBridge?.textToSpeech;
  if (!bridge) return Promise.resolve(null);
  connecting ??= new Promise<MessagePort | null>((resolve) => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if ((event.data as { type?: unknown } | null)?.type !== TEXT_TO_SPEECH_PORT_MESSAGE) return;
      window.removeEventListener("message", onMessage);
      const [next] = event.ports;
      if (!next) return resolve(null);
      next.onmessage = (portEvent: MessageEvent<TextToSpeechResponse>) => receive(portEvent.data);
      port = next;
      resolve(next);
    };
    window.addEventListener("message", onMessage);
    bridge.connect().catch(() => {
      window.removeEventListener("message", onMessage);
      resolve(null);
    });
  }).finally(() => {
    connecting = null;
  });
  return connecting ?? Promise.resolve(port);
}

export async function sendTextToSpeech(request: TextToSpeechRequest) {
  (await connect())?.postMessage(request);
}

export function onTextToSpeechAudio(listener: AudioListener) {
  audioListeners.add(listener);
  return () => audioListeners.delete(listener);
}

function subscribe(listener: () => void) {
  stateListeners.add(listener);
  void connect();
  return () => stateListeners.delete(listener);
}

export function readTextToSpeechState() {
  return state;
}

export function useTextToSpeechState() {
  return useSyncExternalStore(subscribe, () => state);
}

function isReady(current: TextToSpeechState | null) {
  if (!current) return false;
  if (current.config.engine === "api") return current.config.api.baseUrl.length > 0;
  return current.models.some(
    (model) => model.model === current.config.kokoroModel && model.state === "installed",
  );
}

/** Whether a reply can be read now, without re-rendering on download progress. */
export function useTextToSpeechReady() {
  return useSyncExternalStore(subscribe, () => isReady(state));
}

/** Connects if needed, then reports whether text can be read now. */
export async function whenTextToSpeechReady(): Promise<boolean> {
  if (state) return isReady(state);
  if (!(await connect())) return false;
  if (state) return isReady(state);
  // The helper sends its state as soon as a port connects.
  return new Promise((resolve) => {
    const listener = () => {
      stateListeners.delete(listener);
      resolve(isReady(state));
    };
    stateListeners.add(listener);
  });
}
