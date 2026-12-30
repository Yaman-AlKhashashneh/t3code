import { useGT } from "gt-react";
import {
  MinusIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SkipBackIcon,
  SkipForwardIcon,
  XIcon,
} from "lucide-react";
import { useEffect } from "react";

import {
  MAX_SPEED,
  MIN_SPEED,
  setSpeakingSpeed,
  skipSpeaking,
  stopSpeaking,
  stopSpeakingInThread,
  togglePauseSpeaking,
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
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Previous part`}
          disabled={!playback.hasPrevious}
          onClick={() => skipSpeaking(-1)}
        >
          <SkipBackIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={playback.status === "paused" ? gt`Resume reading` : gt`Pause reading`}
          onClick={togglePauseSpeaking}
        >
          {playback.status === "paused" ? (
            <PlayIcon />
          ) : playback.status === "loading" ? (
            <Spinner />
          ) : (
            <PauseIcon />
          )}
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Next part`}
          disabled={!playback.hasNext}
          onClick={() => skipSpeaking(1)}
        >
          <SkipForwardIcon />
        </Button>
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
          <XIcon />
        </Button>
      </div>
    </div>
  );
}
