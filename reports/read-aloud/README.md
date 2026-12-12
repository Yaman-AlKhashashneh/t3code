# Desktop Read Aloud

The `feat/read-aloud-tts` fork adds on-demand speech for assistant replies in T3 Code for Windows, macOS, and Linux. The screenshots use a recorded demo conversation in the Windows Electron app.

This fork addresses the request for per-message speech. [Upstream issue #3964](https://github.com/pingdotgg/t3code/issues/3964)

## Read a reply

The **Read aloud with the desktop engine** button next to **Copy message** reads the reply's prose and skips fenced code, images, and tool output.

![Assistant reply with the Read aloud button and tooltip next to Copy message.](reply-action.png)

The playback bar offers slower, faster, and stop controls. The current sentence is highlighted while it plays. Switching chats stops reply playback.

![A highlighted sentence in the assistant reply and the playback bar at 1.25×.](reply-playback.png)

## Choose a speech engine

Open **Settings → Voice → Text to speech**. Kokoro runs locally after downloading either model. On Windows, the GPU option uses DirectML when supported, with a CPU fallback.

![Kokoro settings with Kokoro Small selected, Kokoro Large available to download, and the GPU switch.](kokoro-settings.png)

The server option sends sentences to an OpenAI-compatible `/audio/speech` endpoint. The settings take a base URL and optional API key, model, and voice.

![Text-to-speech server settings showing the URL, API key, model, and voice fields.](server-settings.png)

## Read selected text

The fork adds **Read Aloud** to the desktop context menu for selected text in chat, diffs, and the Browser panel. This reads the selection as written, including code. The desktop test checked that the menu forwards the selected text for playback. The native menu isn't in the screenshots.

## Verification

Kokoro Small was downloaded and used to play a demo reply. The app highlighted a sentence, changed speed to 1.25×, and removed the controls when stopped. The speech-text tests passed. The external server screenshot shows configuration fields with placeholders.

The branch also includes two fixes outside Read Aloud. Large diffs can restore their scroll position without nesting React updates, and Windows desktop packaging counts the server compile cache in the payload budget. [Diff scroll restoration](https://github.com/Yaman-AlKhashashneh/t3code/commit/c946375f32) · [Windows payload budget](https://github.com/Yaman-AlKhashashneh/t3code/commit/c3d9e9771b)
