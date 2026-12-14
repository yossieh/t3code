// The existing PCM meter publishes a smoothed level every 50 ms. Count audio
// samples, not wall time: a suspended tab or stalled mic is never a pause.
export function createSpeechEndpoint() {
  let voiced = 0;
  let quiet = 0;
  let sent = false;
  return (level: number) => {
    if (sent) return false;
    if (level >= 0.08) {
      voiced++;
      quiet = 0;
    } else if (voiced < 4) {
      voiced = 0;
    } else if (level < 0.04) {
      quiet++;
    } else {
      quiet = 0;
    }
    sent = quiet >= 28;
    return sent;
  };
}

interface Message {
  readonly id: string;
  readonly role: string;
  readonly runId: string | null;
  readonly text: string;
  readonly streaming: boolean;
}

export function callReply(
  messages: readonly Message[],
  runs: readonly { readonly id: string; readonly status: string }[],
  sent: { readonly previousId: string | undefined; readonly text: string },
) {
  const user = messages.findLast((message) => message.role === "user");
  if (!user || user.id === sent.previousId) return { phase: "waiting" } as const;
  if (user.text.trim() !== sent.text) return { phase: "end" } as const;
  const run = runs.findLast((candidate) => candidate.id === user.runId);
  if (
    run?.status === "failed" ||
    run?.status === "interrupted" ||
    run?.status === "cancelled" ||
    run?.status === "rolled_back"
  )
    return { phase: "end" } as const;
  if (run?.status !== "completed") return { phase: "waiting" } as const;
  const reply = messages.findLast(
    (message) => message.runId === run.id && message.role === "assistant",
  );
  if (!reply || reply.streaming || !reply.text.trim()) return { phase: "end" } as const;
  return { phase: "speak", id: reply.id, text: reply.text } as const;
}
