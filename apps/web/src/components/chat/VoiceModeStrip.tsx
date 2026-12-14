import { useGT } from "gt-react";
import type { VoiceModePhase, VoiceSessionTarget } from "@t3tools/client-runtime/voice-mode";
import { AudioLinesIcon, MicIcon, MicOffIcon, ChevronDownIcon } from "lucide-react";
import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import {
  callVolume,
  setCallVolume,
  isVoiceTargetFor,
  useVoiceModeState,
  voiceMode,
} from "~/voice/voiceMode";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Toggle } from "../ui/toggle";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/** Speaker loudness (WebRTC `audioLevel`, 0..1) above which the assistant counts as speaking. */
const SPEAKING_LEVEL = 0.02;
// Per-bar gain so a meter reads as a small waveform rather than one block.
const METER_BARS = [
  { id: "low", gain: 0.6 },
  { id: "mid", gain: 1 },
  { id: "high", gain: 0.75 },
] as const;
const METER_IDLE_SCALE = 0.2;

function meterScale(level: number, gain: number): number {
  // audioLevel is linear amplitude; speech sits well below 0.5, so a square
  // root spreads it over the bar's height.
  return Math.max(METER_IDLE_SCALE, Math.min(1, Math.sqrt(level) * 1.6 * gain));
}

function applyMeterLevel(meter: HTMLElement | null, level: number) {
  if (!meter) return;
  const bars = meter.children;
  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index] as HTMLElement;
    bar.style.transform = `scaleY(${meterScale(level, METER_BARS[index]?.gain ?? 1)})`;
  }
}

function LevelMeter({
  meterRef,
  label,
  staticLevel,
}: {
  meterRef: React.RefObject<HTMLSpanElement | null>;
  label: string;
  /** Fixed bar height when levels are not animated (reduced motion). */
  staticLevel: number;
}) {
  return (
    <span
      ref={meterRef}
      role="img"
      aria-label={label}
      className="flex h-3 flex-none items-center gap-px"
    >
      {METER_BARS.map((bar) => (
        <span
          key={bar.id}
          className="h-full w-0.5 origin-center rounded-full bg-current"
          style={{ transform: `scaleY(${meterScale(staticLevel, bar.gain)})` }}
        />
      ))}
    </span>
  );
}

// Keep transcript deltas and audio samples out of the editor's render path.
export function useCallPlaceholder(phase: VoiceModePhase) {
  const gt = useGT();
  const muted = useSyncExternalStore(voiceMode.subscribe, () => voiceMode.getState().muted);
  const reconnecting = useSyncExternalStore(
    voiceMode.subscribe,
    () => voiceMode.getState().reconnecting,
  );
  const [speaking, setSpeaking] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- short gaps between syllables should not flicker the editor placeholder
  useEffect(() => {
    if (phase !== "active") return;
    let quiet: number | undefined;
    const unsubscribe = voiceMode.subscribeLevels(({ speaker }) => {
      if (speaker > SPEAKING_LEVEL) {
        window.clearTimeout(quiet);
        quiet = undefined;
        setSpeaking(true);
      } else if (quiet === undefined) {
        quiet = window.setTimeout(() => setSpeaking(false), 420);
      }
    });
    return () => {
      unsubscribe();
      window.clearTimeout(quiet);
      setSpeaking(false);
    };
  }, [phase]);
  if (phase === "idle") return null;
  if (phase === "connecting") return reconnecting ? gt`Reconnecting…` : gt`Connecting…`;
  if (speaking) return gt`Codex is speaking…`;
  return muted ? gt`Microphone off` : gt`Listening…`;
}

export const VoiceModeStrip = memo(function VoiceModeStrip({
  target,
}: {
  target: VoiceSessionTarget;
}) {
  const gt = useGT();
  const state = useVoiceModeState();
  if (state.phase === "idle" || !isVoiceTargetFor(state, target)) return null;
  const caption = state.phase === "active" ? state.captions.at(-1) : undefined;
  const words = caption?.text.trim().split(/\s+/u).slice(-12) ?? [];
  return (
    <div
      data-chat-composer-voice-strip="true"
      className="min-h-9 px-4 py-2 text-center text-sm text-foreground"
    >
      <span className="sr-only" role="status">
        {state.phase === "connecting"
          ? state.reconnecting
            ? gt`Reconnecting…`
            : gt`Connecting to Codex…`
          : caption?.final
            ? caption.text
            : ""}
      </span>
      <span aria-hidden className="line-clamp-2 break-words motion-safe:transition-opacity">
        <span className="text-muted-foreground">{words.slice(0, -6).join(" ")} </span>
        {words.slice(-6).join(" ")}
      </span>
    </div>
  );
});

function ActiveCall({ onSettings, onToggle }: { onSettings: () => void; onToggle: () => void }) {
  const gt = useGT();
  const meter = useRef<HTMLSpanElement>(null);
  const state = useVoiceModeState();
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the meter follows live WebRTC samples directly
  useEffect(() => {
    if (reduced) return;
    return voiceMode.subscribeLevels(({ speaker, microphone }) =>
      applyMeterLevel(meter.current, Math.max(speaker, microphone)),
    );
  }, [reduced]);
  const mute = state.muted ? gt`Turn on microphone` : gt`Turn off microphone`;
  return (
    <div data-ui className="flex shrink-0 items-center gap-1">
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        aria-label={mute}
        title={mute}
        onClick={() => voiceMode.toggleMuted()}
      >
        {state.muted ? <MicOffIcon /> : <MicIcon />}
      </Button>
      <Popover>
        <PopoverTrigger
          render={
            <Button size="icon-xs" variant="ghost" type="button" aria-label={gt`Audio settings`} />
          }
        >
          <ChevronDownIcon />
        </PopoverTrigger>
        <PopoverPopup side="top" align="end" className="grid w-64 gap-3 p-4">
          <label className="grid gap-2 text-sm">
            {gt`Call volume`}
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              defaultValue={callVolume()}
              onChange={(event) => setCallVolume(event.target.valueAsNumber)}
            />
          </label>
          <Button variant="secondary" size="sm" type="button" onClick={onSettings}>
            {gt`End call and open mic settings`}
          </Button>
        </PopoverPopup>
      </Popover>
      <Button
        size="sm"
        variant="secondary"
        type="button"
        onClick={onToggle}
        aria-label={gt`End call`}
      >
        {state.phase === "connecting" ? (
          <Spinner />
        ) : (
          <span className="text-blue-600 dark:text-blue-400">
            <LevelMeter
              meterRef={meter}
              label={gt`Call audio level`}
              staticLevel={reduced ? 0.4 : 0}
            />
          </span>
        )}
        {gt`End call`}
      </Button>
    </div>
  );
}

export function ComposerVoiceButton(props: {
  readonly engaged: boolean;
  readonly disabledReason: string | null;
  readonly onToggle: () => void;
  readonly onSettings: () => void;
}) {
  const gt = useGT();
  if (props.engaged) return <ActiveCall onSettings={props.onSettings} onToggle={props.onToggle} />;
  const label = gt`Start voice conversation`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            variant="ghost"
            size="sm"
            pressed={false}
            onPointerDown={(event) => event.preventDefault()}
            onPressedChange={() => {
              if (!props.disabledReason) props.onToggle();
            }}
            aria-disabled={props.disabledReason !== null || undefined}
            aria-label={label}
          />
        }
      >
        <AudioLinesIcon className={props.disabledReason === null ? undefined : "opacity-50"} />
      </TooltipTrigger>
      <TooltipPopup>{props.disabledReason ?? label}</TooltipPopup>
    </Tooltip>
  );
}
