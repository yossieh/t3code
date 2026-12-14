import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { PhoneIcon, PhoneOffIcon, SkipForwardIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { useStableCallback } from "../../hooks/useStableCallback";
import { ensureLocalApi } from "../../localApi";
import { readAloudController as reader } from "../../speech/readAloud";
import type { useEnvironmentSpeechInput } from "../../speech/useEnvironmentSpeechInput";
import { useQuietThreadProjection } from "../../state/entities";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import { callReply, createSpeechEndpoint } from "./threadCall";

type Call =
  | { phase: "listening" }
  | { phase: "waiting"; previousId: string | undefined; text: string }
  | { phase: "speaking"; id: string };

export function ThreadCall(props: {
  thread: ScopedThreadRef;
  owner: string;
  speech: ReturnType<typeof useEnvironmentSpeechInput>;
  busy: boolean;
  disabled: boolean;
  hasDraft: boolean;
  submit: (text: string) => boolean;
}) {
  const gt = useGT();
  const settings = useClientSettings((value) => value.readAloud);
  const { speech, owner } = props;
  const { session } = speech;
  const [call, setCall] = useState<Call | null>(null);
  const projection = useQuietThreadProjection(call ? props.thread : null)?.projection;
  // Audio callbacks can finish after hangup, including during a subsequent call.
  const mounted = useRef(false);
  const current = useRef<Call | null>(null);
  const transition = (next: Call | null) => {
    current.current = next;
    setCall(next);
  };
  const hangUp = useStableCallback(() => {
    const active = current.current;
    if (!active) return;
    transition(null);
    if (
      active.phase === "listening" &&
      session?.ownerKey === owner &&
      session.state.phase !== "idle" &&
      session.state.phase !== "error"
    )
      session.cancel();
    if (active.phase === "speaking" && (reader.getSnapshot().id ?? active.id) === active.id)
      reader.stop();
  });
  const listen = useStableCallback(async () => {
    if (
      !mounted.current ||
      !session ||
      props.busy ||
      props.disabled ||
      props.hasDraft ||
      document.hidden ||
      settings.provider === "off" ||
      !speech.available ||
      speech.state.phase !== "idle" ||
      reader.getSnapshot().status !== "idle"
    )
      return hangUp();
    const listening = { phase: "listening" } as const;
    transition(listening);
    await speech.start().catch(() => {
      if (current.current === listening) hangUp();
    });
    if (
      current.current === listening &&
      (session.ownerKey !== owner || session.state.phase !== "recording")
    )
      hangUp();
  });

  // A hidden composer must never send a transcript or restart its microphone.
  useLayoutEffect(() => {
    mounted.current = true;
    const hide = () => {
      if (document.hidden) hangUp();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      mounted.current = false;
      document.removeEventListener("visibilitychange", hide);
      hangUp();
    };
  }, [hangUp, session]);

  const finish = useStableCallback((listening: Call, text: string) => {
    if (current.current !== listening) return;
    if (
      !projection ||
      document.hidden ||
      props.disabled ||
      props.busy ||
      !text.trim() ||
      text.trimStart().startsWith("/") ||
      !props.submit(text)
    )
      return hangUp();
    transition({
      phase: "waiting",
      previousId: projection.messages.findLast((message) => message.role === "user")?.id,
      text: text.trim(),
    });
  });

  useLayoutEffect(() => {
    if (call?.phase !== "listening" || !session || speech.state.phase !== "recording") return;
    const endpoint = createSpeechEndpoint();
    return session.subscribeActivity(() => {
      if (
        current.current === call &&
        session.ownerKey === owner &&
        session.state.phase === "recording" &&
        endpoint(session.getActivity().level)
      ) {
        session.queueSubmission(owner, (text) => finish(call, text), { requireEmptyDraft: true });
      }
    });
  }, [call, finish, owner, session, speech.state.phase]);

  useLayoutEffect(() => {
    if (!call || current.current !== call) return;
    if (settings.provider === "off" || props.disabled || speech.state.phase === "error")
      return hangUp();
    if (call.phase === "listening") {
      if (props.busy || props.hasDraft || speech.state.phase === "idle") hangUp();
      return;
    }
    if (call.phase !== "waiting" || !projection) return;
    if (props.hasDraft && !props.busy) return hangUp();
    const reply = callReply(projection.messages, projection.runs, call);
    if (reply.phase === "end") return hangUp();
    if (reply.phase !== "speak" || props.busy) return;
    if (reader.getSnapshot().status !== "idle" || speech.blocksSubmission) return hangUp();
    const speaking = { phase: "speaking", id: reply.id } as const;
    transition(speaking);
    void reader.start(reply.id, reply.text, settings).then(
      () => {
        if (current.current === speaking) void listen();
      },
      () => {
        if (current.current === speaking) hangUp();
      },
    );
  }, [
    call,
    hangUp,
    listen,
    projection,
    props.busy,
    props.disabled,
    props.hasDraft,
    settings,
    speech.blocksSubmission,
    speech.state.phase,
  ]);

  // A rejected dispatch may never produce a run. Only bound the wait for
  // acknowledgement; a coding task itself can take as long as it needs.
  const awaitingMessage =
    call?.phase === "waiting" &&
    projection?.messages.findLast((message) => message.role === "user")?.id === call.previousId;
  useLayoutEffect(() => {
    if (!awaitingMessage) return;
    const timeout = window.setTimeout(hangUp, 30_000);
    return () => window.clearTimeout(timeout);
  }, [awaitingMessage, hangUp]);

  const start = async () => {
    if (settings.provider === "off" || !session) {
      toastManager.add({
        type: "info",
        title: gt`Set up dictation and Read Aloud in Settings → Voice to start a call.`,
      });
      return;
    }
    if (
      await ensureLocalApi().dialogs.confirm(
        gt`Send speech automatically after a pause? Replies play aloud and the microphone restarts after each reply. This uses your configured voice services.`,
      )
    )
      void listen();
  };
  if (!call && (props.hasDraft || props.busy || props.disabled || speech.state.phase !== "idle"))
    return null;
  const label = call ? gt`End call` : gt`Start voice call`;
  return (
    <div data-ui className="flex shrink-0 items-center gap-1">
      {call && (
        <span role="status" className="text-xs">
          {call.phase === "waiting"
            ? gt`Waiting…`
            : call.phase === "speaking"
              ? gt`Speaking`
              : speech.state.phase === "recording"
                ? gt`Listening`
                : gt`Processing…`}
        </span>
      )}
      {call?.phase === "speaking" && (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={gt`Stop speaking and listen`}
          onClick={() => {
            reader.stop();
            void listen();
          }}
        >
          <SkipForwardIcon />
        </Button>
      )}
      <SharedTooltipTrigger
        label={label}
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={label}
            className={call ? "text-destructive" : undefined}
            onClick={call ? hangUp : start}
          />
        }
      >
        {call ? <PhoneOffIcon /> : <PhoneIcon />}
      </SharedTooltipTrigger>
    </div>
  );
}
