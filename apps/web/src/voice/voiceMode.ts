import { chooseRecordingMicrophone } from "../speech/browserMicrophones";
import { hasPresentedActiveVoiceInput } from "../speech/voiceInputSession";
import { msg } from "gt-react";
import { m } from "../i18n/messages";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  VoiceModeController,
  describeVoiceEnd,
  makeVoiceSessionOpener,
  makeVoiceSessionValidator,
  type VoiceMediaStream,
  type VoiceModePhase,
  type VoiceModePlatform,
  type VoiceModeState,
  type VoicePeerConnection,
  type VoiceSessionTarget,
} from "@t3tools/client-runtime/voice-mode";
import * as Effect from "effect/Effect";
import { AtomRegistry } from "effect/reactivity";
import { useSyncExternalStore } from "react";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import type { VoiceAvailability } from "./voiceAvailability";

async function getMicrophone(): Promise<MediaStream> {
  const mediaDevices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
  // Browsers only expose the microphone API on secure origins, so a remote
  // environment opened over plain HTTP has no `mediaDevices` at all.
  if (!mediaDevices?.getUserMedia) {
    return Promise.reject(
      new Error("Voice needs microphone access, which requires HTTPS when connecting remotely."),
    );
  }
  const deviceId = await chooseRecordingMicrophone();
  return mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
}

let output: HTMLAudioElement | null = null;
let volume = 1;

export function callVolume() {
  return volume;
}

export function setCallVolume(value: number) {
  volume = Math.min(1, Math.max(0, value));
  if (output) output.volume = volume;
}

function playRemoteAudio(stream: VoiceMediaStream): () => void {
  const audio = new Audio();
  output = audio;
  audio.volume = volume;
  audio.autoplay = true;
  audio.srcObject = stream as MediaStream;
  void audio.play().catch(() => {
    if (output !== audio) return;
    voiceMode.stop();
    toastManager.add({
      type: "error",
      title: m(msg("Could not play call audio. Check audio permissions and try again.")),
    });
  });
  return () => {
    if (output === audio) output = null;
    audio.pause();
    audio.srcObject = null;
  };
}

// The voice stream runs on the connection runtime, which owns the environment
// registry. Mounting keeps that runtime alive for the conversation.
const runOnConnectionRuntime = (
  effect: Effect.Effect<
    void,
    never,
    import("@t3tools/client-runtime/connection").EnvironmentRegistry.EnvironmentRegistry
  >,
) =>
  Effect.runFork(
    Effect.scoped(
      AtomRegistry.mount(appAtomRegistry, connectionAtomRuntime).pipe(
        Effect.andThen(AtomRegistry.getResult(appAtomRegistry, connectionAtomRuntime)),
        Effect.flatMap((context) => Effect.provideContext(effect, context)),
      ),
    ).pipe(Effect.orDie),
  );

const openSession = makeVoiceSessionOpener(runOnConnectionRuntime, m);

const platform: VoiceModePlatform = {
  resolveMessage: m,
  // The DOM's overloaded addEventListener does not fit the structural `never`
  // listener in VoicePeerConnection, though the runtime shape matches.
  createPeerConnection: () => new RTCPeerConnection() as unknown as VoicePeerConnection,
  validateTarget: makeVoiceSessionValidator(runOnConnectionRuntime, m),
  getMicrophone,
  playRemoteAudio,
  openSession,
};

/** The app's single voice conversation. The microphone is exclusive, so there is one per client. */
export const voiceMode = new VoiceModeController(platform);

export function isVoiceTargetFor(
  state: VoiceModeState,
  target: VoiceSessionTarget | null,
): boolean {
  return (
    target !== null &&
    state.target !== null &&
    state.target.environmentId === target.environmentId &&
    state.target.threadId === target.threadId
  );
}

export function useVoiceModeState(): VoiceModeState {
  return useSyncExternalStore(voiceMode.subscribe, voiceMode.getState, voiceMode.getState);
}

/** The conversation phase on `target`; "idle" while voice is off or on another thread. */
export function useVoicePhaseFor(target: VoiceSessionTarget | null): VoiceModePhase {
  const getPhase = () => {
    const state = voiceMode.getState();
    return isVoiceTargetFor(state, target) ? state.phase : "idle";
  };
  return useSyncExternalStore(voiceMode.subscribe, getPhase, getPhase);
}

/**
 * Starts or stops voice on `target`. An unavailable thread explains why
 * instead of failing on the server.
 */
export function toggleThreadVoice(target: VoiceSessionTarget, availability: VoiceAvailability) {
  if (voiceMode.isActiveFor(target)) {
    voiceMode.stop();
    return;
  }
  if (availability.kind === "unsupported") return;
  if (availability.kind === "unavailable") {
    toastManager.add({ type: "info", title: availability.reason });
    return;
  }
  if (hasPresentedActiveVoiceInput()) {
    toastManager.add({ type: "info", title: m(msg("Finish dictation before starting a call.")) });
    return;
  }
  void voiceMode.start(target);
}

// Errors and provider-side ends surface once as a toast on the conversation's
// thread. A user stop leaves neither set, so it stays silent.
let lastPhase: VoiceModePhase = "idle";
voiceMode.subscribe((state) => {
  const previousPhase = lastPhase;
  lastPhase = state.phase;
  if (state.phase !== "idle" || state.target === null) return;
  if (state.error === null && state.endedReason === null) return;
  const threadRef = scopeThreadRef(
    EnvironmentId.make(state.target.environmentId),
    ThreadId.make(state.target.threadId),
  );
  if (state.error !== null) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title:
          previousPhase === "active"
            ? m(msg("Voice conversation ended"))
            : m(msg("Couldn't start voice")),
        description: state.error,
        data: { threadRef },
      }),
    );
  } else if (state.endedReason !== null) {
    toastManager.add({
      type: "info",
      title: describeVoiceEnd(state.endedReason, m),
      data: { threadRef },
    });
  }
  voiceMode.dismiss();
});
