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
  | {
      readonly status: "loading" | "playing" | "paused";
      readonly key: string;
      readonly threadKey: string;
      readonly hasPrevious: boolean;
      readonly hasNext: boolean;
    };

// Synthesize a little ahead of playback, never the whole reply at once.
const LOOKAHEAD = 2;
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 2;

interface Session {
  readonly key: string;
  readonly threadKey: string;
  readonly sentences: readonly string[];
  index: number;
  paused: boolean;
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
    releaseElement(ended);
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

function releaseElement(current: Session) {
  if (!current.element) return;
  current.element.onended = null;
  current.element.onerror = null;
  current.element.pause();
  current.element = null;
}

function publish(current: Session) {
  setPlayback({
    status: current.paused ? "paused" : current.element ? "playing" : "loading",
    key: current.key,
    threadKey: current.threadKey,
    hasPrevious: current.index > 0,
    hasNext: current.index < current.sentences.length - 1,
  });
}

function playCurrent(current: Session) {
  if (session !== current) return;
  const url = current.clips.get(current.index);
  if (!current.paused && url) {
    if (!current.element) {
      // An audio element changes speed without changing pitch.
      const element = new Audio(url);
      element.preservesPitch = true;
      element.playbackRate = currentSpeed();
      element.onended = () => {
        if (session !== current) return;
        if (current.index + 1 >= current.sentences.length) return finish();
        moveTo(current, current.index + 1);
      };
      element.onerror = () => finish(msg("The text-to-speech audio could not be played."));
      current.element = element;
    }
    void current.element.play().catch(() => undefined);
  }
  publish(current);
}

/** Makes `index` the current sentence, keeping only the audio of its neighbours. */
function moveTo(current: Session, index: number) {
  releaseElement(current);
  current.index = index;
  const cancelled: number[] = [];
  for (const [other, id] of current.requests) {
    if (Math.abs(other - index) <= LOOKAHEAD) continue;
    const url = current.clips.get(other);
    if (url) URL.revokeObjectURL(url);
    else cancelled.push(id);
    current.clips.delete(other);
    current.requests.delete(other);
  }
  if (cancelled.length > 0) void sendTextToSpeech({ type: "cancel", ids: cancelled });
  for (let ahead = 0; ahead <= LOOKAHEAD; ahead++) request(current, index + ahead);
  highlightReadAloudSentence(current.key, current.sentences[index]!, index);
  playCurrent(current);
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
    paused: false,
    requests: new Map(),
    clips: new Map(),
    element: null,
  };
  session = current;
  moveTo(current, 0);
}

/** Pauses the reading, or resumes it from the exact point it was paused. */
export function togglePauseSpeaking() {
  if (!session) return;
  session.paused = !session.paused;
  if (session.paused) session.element?.pause();
  playCurrent(session);
}

/** Moves to the next (1) or previous (-1) sentence; a paused reading stays paused there. */
export function skipSpeaking(step: 1 | -1) {
  if (!session) return;
  const index = session.index + step;
  if (index >= 0 && index < session.sentences.length) moveTo(session, index);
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
