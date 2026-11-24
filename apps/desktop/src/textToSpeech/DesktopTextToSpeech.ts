import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Electron from "electron";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";

/** Kokoro and remote TTS run in a utility process so synthesis never blocks the main process. */
export class DesktopTextToSpeech extends Context.Service<
  DesktopTextToSpeech,
  {
    /** A port to the helper for one renderer; the helper starts on first use. */
    readonly connect: Effect.Effect<Electron.MessagePortMain>;
  }
>()("@t3tools/desktop/textToSpeech/DesktopTextToSpeech") {}

export const layer = Layer.effect(
  DesktopTextToSpeech,
  Effect.gen(function* () {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const { path } = environment;
    const hostEnvironment = yield* HostProcess.Environment;
    let helper: Electron.UtilityProcess | null = null;

    const ensureHelper = () => {
      if (helper) return helper;
      const child = Electron.utilityProcess.fork(
        path.join(environment.dirname, "textToSpeech", "TextToSpeechHost.cjs"),
        [],
        {
          serviceName: "T3 Code Text to Speech",
          env: {
            ...hostEnvironment,
            T3CODE_TEXT_TO_SPEECH_DIR: path.join(environment.stateDir, "text-to-speech"),
          },
        },
      );
      child.once("exit", () => {
        if (helper === child) helper = null;
      });
      helper = child;
      return child;
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        helper?.kill();
        helper = null;
      }),
    );

    return DesktopTextToSpeech.of({
      connect: Effect.sync(() => {
        const { port1, port2 } = new Electron.MessageChannelMain();
        ensureHelper().postMessage({ type: "connect" }, [port1]);
        return port2;
      }),
    });
  }),
);
