import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { speakableSentences } from "@t3tools/shared/markdownSpeech";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { SquareIcon, AudioLinesIcon } from "lucide-react";
import { use } from "react";

import { useTextToSpeechReady } from "~/speech/textToSpeechClient";
import { speakSentences, stopSpeaking, useTextToSpeechPlayback } from "~/speech/textToSpeechPlayer";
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
  const active = playback !== "idle";
  const label = active ? gt`Stop reading` : gt`Read aloud with the desktop engine`;

  const onClick = () => {
    if (active) return stopSpeaking();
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
        ) : active ? (
          <SquareIcon className="size-3" />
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
