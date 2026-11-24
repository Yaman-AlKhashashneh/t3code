import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ElectronWindow from "../../electron/ElectronWindow.ts";
import * as DesktopTextToSpeech from "../../textToSpeech/DesktopTextToSpeech.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

// Invoke cannot carry a MessagePort back, so the port follows as a message to the main window.
export const textToSpeechConnect = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.TEXT_TO_SPEECH_CONNECT_CHANNEL,
  payload: Schema.Void,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.textToSpeech.connect")(function* () {
    const main = yield* (yield* ElectronWindow.ElectronWindow).main;
    if (Option.isNone(main)) return;
    const port = yield* (yield* DesktopTextToSpeech.DesktopTextToSpeech).connect;
    main.value.webContents.postMessage(IpcChannels.TEXT_TO_SPEECH_PORT_CHANNEL, null, [port]);
  }),
});
