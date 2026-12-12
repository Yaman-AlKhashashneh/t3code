import { speakablePlainTextSentences } from "@t3tools/shared/markdownSpeech";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { whenTextToSpeechReady } from "~/speech/textToSpeechClient";
import { speakSentences } from "~/speech/textToSpeechPlayer";
import { ReadAloudControls } from "./ReadAloudControls";

// Selections can come from any page, so their playback belongs to no thread.
const SELECTION_READ_KEY = "selection";

/** Reads text chosen with the desktop context menu's "Read Aloud", wherever it was selected. */
export function ReadAloudSelectionHost() {
  const navigate = useNavigate();

  const readSelection = useEffectEvent(async (text: string) => {
    if (!(await whenTextToSpeechReady())) {
      void navigate({ to: "/settings/voice", hash: "text-to-speech-engine" });
      return;
    }
    speakSentences(SELECTION_READ_KEY, SELECTION_READ_KEY, speakablePlainTextSentences(text));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the desktop context menu, an external system
  useEffect(
    () =>
      window.desktopBridge?.textToSpeech?.onReadSelection((text) => {
        void readSelection(text);
      }),
    [],
  );

  return (
    <ReadAloudControls
      threadKey={SELECTION_READ_KEY}
      className="fixed top-[calc(var(--workspace-topbar-height)+0.5rem)] z-40"
    />
  );
}
