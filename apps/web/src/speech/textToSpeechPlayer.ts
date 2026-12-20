import { getMessages, msg, type Msg } from "gt-react";
import { useSyncExternalStore } from "react";

import { toastManager } from "../components/ui/toast";
import { clearReadAloudHighlight, highlightReadAloudSentence } from "./desktopReadAloudHighlight";
import {
  onTextToSpeechAudio,
  readTextToSpeechState,
  sendTextToSpeech,
  useTextToSpeechState,
} from "./textToSpeechClient";

export type TextToSpeechPlayback =
  | { readonly status: "idle" }
  | { readonly status: "loading" | "playing"; readonly key: string; readonly threadKey: string };

// Synthesize a little ahead of playback, never the whole reply at once.
const LOOKAHEAD = 2;
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 2;

interface Session {
  readonly key: string;
  readonly threadKey: string;
  readonly sentences: readonly string[];
  index: number;
  readonly requests: Map<number, number>;
  readonly clips: Map<number, string>;
  element: HTMLAudioElement | null;
}

let playback: TextToSpeechPlayback = { status: "idle" };
const listeners = new Set<() => void>();
let session: Session | null = null;
let speed: number | null = null;
let nextId = 0;

function notify() {
  for (const listener of listeners) listener();
}

function setPlayback(next: TextToSpeechPlayback) {
  playback = next;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** This reply's playback; other replies' changes don't re-render it. */
export function useTextToSpeechPlayback(key: string) {
  return useSyncExternalStore(subscribe, () =>
    playback.status !== "idle" && playback.key === key ? playback.status : "idle",
  );
}

export function useTextToSpeechPlaybackState() {
  return useSyncExternalStore(subscribe, () => playback);
}

function currentSpeed() {
  return speed ?? readTextToSpeechState()?.config.speed ?? 1;
}

/** The playback speed, updated as soon as it changes rather than after the helper saves it. */
export function useSpeakingSpeed() {
  const saved = useTextToSpeechState()?.config.speed;
  const local = useSyncExternalStore(subscribe, () => speed);
  return local ?? saved ?? 1;
}

/** Mono Float32 PCM as a 16-bit WAV, so an audio element can play it. */
function encodeWav(pcm: Float32Array, sampleRate: number): Blob {
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const ascii = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index++)
      view.setUint8(offset + index, text.charCodeAt(index));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  for (let index = 0; index < pcm.length; index++) {
    const sample = Math.max(-1, Math.min(1, pcm[index] ?? 0));
    view.setInt16(44 + index * 2, Math.round(sample * 0x7fff), true);
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}

function request(current: Session, index: number) {
  if (index >= current.sentences.length || current.requests.has(index)) return;
  const id = ++nextId;
  current.requests.set(index, id);
  void sendTextToSpeech({ type: "synthesize", id, text: current.sentences[index]! });
}

function finish(error?: string | Msg) {
  const ended = session;
  session = null;
  if (ended) {
    const pending = [...ended.requests.values()];
    if (pending.length > 0) void sendTextToSpeech({ type: "cancel", ids: pending });
    if (ended.element) {
      ended.element.onended = null;
      ended.element.onerror = null;
      ended.element.pause();
    }
    for (const url of ended.clips.values()) URL.revokeObjectURL(url);
  }
  clearReadAloudHighlight();
  setPlayback({ status: "idle" });
  if (error) {
    void getMessages().then((m) => {
      toastManager.add({
        type: "error",
        title: m(msg("Could not read the reply aloud")),
        description: typeof error === "string" ? error : m(error),
      });
    });
  }
}

function playCurrent(current: Session) {
  if (session !== current || current.element) return;
  const url = current.clips.get(current.index);
  if (!url) {
    setPlayback({ status: "loading", key: current.key, threadKey: current.threadKey });
    return;
  }
  // An audio element changes speed without changing pitch.
  const element = new Audio(url);
  element.preservesPitch = true;
  element.playbackRate = currentSpeed();
  const next = () => {
    if (session !== current) return;
    current.element = null;
    URL.revokeObjectURL(url);
    current.clips.delete(current.index);
    current.requests.delete(current.index);
    current.index += 1;
    if (current.index >= current.sentences.length) return finish();
    playCurrent(current);
  };
  element.onended = next;
  element.onerror = () => finish(msg("The text-to-speech audio could not be played."));
  current.element = element;
  void element.play().catch(() => undefined);
  highlightReadAloudSentence(current.key, current.sentences[current.index]!);
  setPlayback({ status: "playing", key: current.key, threadKey: current.threadKey });
  for (let ahead = 1; ahead <= LOOKAHEAD; ahead++) request(current, current.index + ahead);
}

onTextToSpeechAudio((message) => {
  const current = session;
  if (!current) return;
  const index = [...current.requests].find(([, id]) => id === message.id)?.[0];
  if (index === undefined) return;
  if (message.type === "error") return finish(message.message);
  const blob =
    message.type === "audio"
      ? encodeWav(message.pcm, message.sampleRate)
      : new Blob([new Uint8Array(message.bytes)]);
  current.clips.set(index, URL.createObjectURL(blob));
  if (index === current.index) playCurrent(current);
});

/** Reads `sentences` aloud, replacing anything already playing. `key` names the reply. */
export function speakSentences(key: string, threadKey: string, sentences: readonly string[]) {
  stopSpeaking();
  if (sentences.length === 0) return;
  const current: Session = {
    key,
    threadKey,
    sentences,
    index: 0,
    requests: new Map(),
    clips: new Map(),
    element: null,
  };
  session = current;
  setPlayback({ status: "loading", key, threadKey });
  for (let index = 0; index <= LOOKAHEAD; index++) request(current, index);
}

export function stopSpeaking() {
  if (session) finish();
}

export function stopSpeakingInThread(threadKey: string) {
  if (session?.threadKey === threadKey) finish();
}

/** Changes playback speed at once; the audio itself is always made at normal speed. */
export function setSpeakingSpeed(next: number) {
  speed = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, next)) * 100) / 100;
  if (session?.element) session.element.playbackRate = speed;
  notify();
  void sendTextToSpeech({ type: "configure", patch: { speed } });
}
