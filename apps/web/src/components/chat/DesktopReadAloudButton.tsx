import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { speakableSentences } from "@t3tools/shared/markdownSpeech";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { AudioLinesIcon, PauseIcon, PlayIcon } from "lucide-react";
import { use } from "react";

import { useTextToSpeechReady } from "~/speech/textToSpeechClient";
import {
  speakSentences,
  togglePauseSpeaking,
  useTextToSpeechPlayback,
} from "~/speech/textToSpeechPlayer";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { TimelineRowCtx } from "./timelineRowContext";

export function DesktopReadAloudButton({ messageKey, text }: { messageKey: string; text: string }) {
  const gt = useGT();
  const navigate = useNavigate();
  const ctx = use(TimelineRowCtx);
  const ready = useTextToSpeechReady();
  const playback = useTextToSpeechPlayback(messageKey);
  const label =
    playback === "idle"
      ? gt`Read aloud with the desktop engine`
      : playback === "paused"
        ? gt`Resume reading`
        : gt`Pause reading`;

  const onClick = () => {
    if (playback !== "idle") return togglePauseSpeaking();
    if (!ready) {
      void navigate({ to: "/settings/voice", hash: "text-to-speech-engine" });
      return;
    }
    const threadKey = ctx.threadRef ? scopedThreadKey(ctx.threadRef) : "";
    speakSentences(messageKey, threadKey, speakableSentences(text));
  };

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={label}
            onClick={onClick}
            type="button"
            size="xs"
            variant="ghost-muted"
          />
        }
      >
        {playback === "loading" ? (
          <Spinner className="size-3" />
        ) : playback === "playing" ? (
          <PauseIcon className="size-3" />
        ) : playback === "paused" ? (
          <PlayIcon className="size-3" />
        ) : (
          <AudioLinesIcon className="size-3" />
        )}
      </TooltipTrigger>
      <TooltipPopup side="top">
        <p>{label}</p>
      </TooltipPopup>
    </Tooltip>
  );
}
