import type {
  TextToSpeechEngine,
  TextToSpeechKokoroModel,
  TextToSpeechModelStatus,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import type { ReactNode } from "react";
import { CheckIcon, DownloadIcon, Trash2Icon, XIcon } from "lucide-react";

import { sendTextToSpeech, useTextToSpeechState } from "~/speech/textToSpeechClient";
import { speakSentences } from "~/speech/textToSpeechPlayer";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const isWindows = typeof navigator !== "undefined" && navigator.userAgent.includes("Windows");
const formatSize = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

function ModelRow({ status, selected }: { status: TextToSpeechModelStatus; selected: boolean }) {
  const gt = useGT();
  const name = status.model === "large" ? gt("Kokoro Large") : gt("Kokoro Small");
  const percent =
    status.state === "downloading" ? Math.round(((status.downloaded ?? 0) / status.size) * 100) : 0;
  const description =
    status.state === "downloading"
      ? gt("{percent}% downloaded", { percent })
      : status.error
        ? gt("Download failed: {error}", { error: status.error })
        : status.model === "large"
          ? gt("Full precision, the best Kokoro voice quality. {size}.", {
              size: formatSize(status.size),
            })
          : gt("Compressed, a smaller download with slightly rougher audio. {size}.", {
              size: formatSize(status.size),
            });
  const select = () =>
    void sendTextToSpeech({ type: "configure", patch: { kokoroModel: status.model } });

  return (
    <SettingsRow
      title={name}
      description={description}
      control={
        <div className="flex items-center gap-1.5">
          {status.state === "downloading" ? (
            <Button
              size="sm"
              variant="outline"
              aria-label={gt("Cancel {name} download", { name })}
              onClick={() =>
                void sendTextToSpeech({ type: "cancel-download", model: status.model })
              }
            >
              <XIcon />
              <T>Cancel</T>
            </Button>
          ) : status.state === "missing" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void sendTextToSpeech({ type: "download", model: status.model })}
            >
              <DownloadIcon />
              <T>Download</T>
            </Button>
          ) : selected ? (
            <Button size="sm" variant="secondary" disabled>
              <CheckIcon />
              <T>Selected</T>
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={select}>
              <T>Use model</T>
            </Button>
          )}
          {status.state === "installed" ? (
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={gt("Delete {name}", { name })}
              onClick={() => void sendTextToSpeech({ type: "remove", model: status.model })}
            >
              <Trash2Icon />
            </Button>
          ) : null}
        </div>
      }
    />
  );
}

function ApiField({
  searchProps,
  title,
  description,
  value,
  placeholder,
  secret = false,
  onCommit,
  extra,
}: {
  searchProps?: ReturnType<ReturnType<typeof useSearchableSetting>>;
  title: string;
  description: string;
  value: string;
  placeholder: string;
  secret?: boolean;
  onCommit: (value: string) => void;
  extra?: ReactNode;
}) {
  return (
    <SettingsRow
      {...searchProps}
      title={title}
      description={description}
      control={
        <div className="flex items-center gap-1.5">
          <Input
            key={value}
            type={secret ? "password" : "text"}
            defaultValue={value}
            placeholder={placeholder}
            aria-label={title}
            className="@min-[32rem]/settings-row:w-64"
            onBlur={(event) => {
              const next = event.target.value.trim();
              if (next !== value) onCommit(next);
            }}
          />
          {extra}
        </div>
      }
    />
  );
}

export function TextToSpeechSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const state = useTextToSpeechState();
  if (!state) return null;
  const { config } = state;
  const engineLabels: Record<TextToSpeechEngine, string> = {
    kokoro: gt("Kokoro on this computer"),
    api: gt("Text-to-speech server"),
  };
  const kokoroReady = state.models.some(
    (model) => model.model === config.kokoroModel && model.state === "installed",
  );
  const canTest = config.engine === "api" ? config.api.baseUrl.length > 0 : kokoroReady;
  const configureApi = (api: {
    baseUrl?: string;
    model?: string;
    voice?: string;
    apiKey?: string;
  }) => void sendTextToSpeech({ type: "configure", patch: { api } });

  return (
    <SettingsSection id="voice-text-to-speech" title={gt("Text to speech")}>
      <SettingsRow
        {...setting("text-to-speech-engine")}
        title={gt("Read replies with")}
        description={
          config.engine === "api"
            ? gt("Replies are sent to your server, which can run any model on a stronger GPU.")
            : gt("Replies are read on this computer and never leave it.")
        }
        control={
          <Select
            value={config.engine}
            onValueChange={(value) => {
              if (value) {
                void sendTextToSpeech({
                  type: "configure",
                  patch: { engine: value as TextToSpeechEngine },
                });
              }
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Read replies with")}>
              <SelectValue>{engineLabels[config.engine]}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {(Object.keys(engineLabels) as TextToSpeechEngine[]).map((engine) => (
                <SelectItem key={engine} value={engine}>
                  {engineLabels[engine]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      {config.engine === "kokoro" ? (
        <>
          {state.models.map((status) => (
            <ModelRow
              key={status.model}
              status={status}
              selected={status.model === (config.kokoroModel satisfies TextToSpeechKokoroModel)}
            />
          ))}
          <SettingsRow
            {...setting("text-to-speech-gpu")}
            title={gt("Use the GPU")}
            description={
              !isWindows
                ? gt(
                    "GPU acceleration for Kokoro is available on Windows; this computer uses the CPU.",
                  )
                : config.useGpu && config.gpuFailed
                  ? gt("Your GPU could not run Kokoro, so it runs on the CPU.")
                  : state.device === "gpu"
                    ? gt("Running on the GPU.")
                    : gt("Runs on the GPU when its driver supports Kokoro, otherwise on the CPU.")
            }
            control={
              <Switch
                checked={isWindows && config.useGpu}
                disabled={!isWindows}
                aria-label={gt("Use the GPU")}
                onCheckedChange={(useGpu) =>
                  void sendTextToSpeech({ type: "configure", patch: { useGpu } })
                }
              />
            }
          />
        </>
      ) : (
        <>
          <ApiField
            searchProps={setting("text-to-speech-server")}
            title={gt("Server URL")}
            description={gt(
              "An OpenAI-compatible endpoint; T3 Code posts to /audio/speech under it.",
            )}
            value={config.api.baseUrl}
            placeholder="http://192.168.1.20:8880/v1"
            onCommit={(baseUrl) => configureApi({ baseUrl })}
          />
          <ApiField
            title={gt("API key")}
            description={
              config.api.hasApiKey
                ? gt("A key is saved on this computer. Enter a new one to replace it.")
                : gt("Optional. Sent as a bearer token.")
            }
            value=""
            placeholder={config.api.hasApiKey ? "••••••••" : ""}
            secret
            onCommit={(apiKey) => configureApi({ apiKey })}
            extra={
              config.api.hasApiKey ? (
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={gt("Remove API key")}
                  onClick={() => configureApi({ apiKey: "" })}
                >
                  <Trash2Icon />
                </Button>
              ) : null
            }
          />
          <ApiField
            title={gt("Model")}
            description={gt("The model name your server expects, if it needs one.")}
            value={config.api.model}
            placeholder="kokoro"
            onCommit={(model) => configureApi({ model })}
          />
          <ApiField
            title={gt("Voice")}
            description={gt("The voice name your server expects, if it needs one.")}
            value={config.api.voice}
            placeholder="af_heart"
            onCommit={(voice) => configureApi({ voice })}
          />
        </>
      )}
      <SettingsRow
        title={gt("Try it")}
        description={gt("Reads a short sample with the current settings.")}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={!canTest}
            onClick={() =>
              speakSentences("text-to-speech-sample", "settings", [
                gt("This is how T3 Code will read replies to you."),
              ])
            }
          >
            <T>Play sample</T>
          </Button>
        }
      />
    </SettingsSection>
  );
}
