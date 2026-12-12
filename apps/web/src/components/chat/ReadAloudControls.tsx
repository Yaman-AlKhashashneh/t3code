import { T, useGT } from "gt-react";
import { MinusIcon, PlusIcon, SquareIcon } from "lucide-react";
import { useEffect } from "react";

import {
  MAX_SPEED,
  MIN_SPEED,
  setSpeakingSpeed,
  stopSpeaking,
  stopSpeakingInThread,
  useSpeakingSpeed,
  useTextToSpeechPlaybackState,
} from "~/speech/textToSpeechPlayer";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

const STEP = 0.25;

/** Shown while a reply in this thread is being read; leaving the thread stops it. */
export function ReadAloudControls({
  threadKey,
  className = "absolute top-2 z-20",
}: {
  threadKey: string | null;
  className?: string;
}) {
  const gt = useGT();
  const playback = useTextToSpeechPlaybackState();
  const speed = useSpeakingSpeed();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stops audio playback, an external system, when the chat changes or closes
  useEffect(() => {
    if (threadKey === null) return;
    return () => stopSpeakingInThread(threadKey);
  }, [threadKey]);

  if (playback.status === "idle" || playback.threadKey !== threadKey) return null;

  return (
    <div className={cn("pointer-events-none inset-x-0 flex justify-center", className)}>
      <div
        role="toolbar"
        aria-label={gt`Read aloud`}
        className="pointer-events-auto flex items-center gap-1 rounded-full border bg-popover px-1.5 py-1 text-popover-foreground shadow-md"
      >
        {playback.status === "loading" ? (
          <Spinner className="mx-1 size-3.5" />
        ) : (
          <span className="px-1.5 text-xs text-muted-foreground">
            <T>Reading</T>
          </span>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Slower`}
          disabled={speed <= MIN_SPEED}
          onClick={() => setSpeakingSpeed(speed - STEP)}
        >
          <MinusIcon />
        </Button>
        <span className="w-10 text-center text-xs tabular-nums">{`${speed.toFixed(2).replace(/0$/, "")}×`}</span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Faster`}
          disabled={speed >= MAX_SPEED}
          onClick={() => setSpeakingSpeed(speed + STEP)}
        >
          <PlusIcon />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label={gt`Stop reading`} onClick={stopSpeaking}>
          <SquareIcon />
        </Button>
      </div>
    </div>
  );
}
