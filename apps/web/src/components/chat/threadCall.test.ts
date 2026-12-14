import { expect, it } from "vitest";

import { callReply, createSpeechEndpoint } from "./threadCall";

it("requires sustained voice and a full pause, then submits once", () => {
  const endpoint = createSpeechEndpoint();
  const feed = (level: number, count: number) =>
    Array.from({ length: count }, () => endpoint(level)).filter(Boolean).length;
  expect(feed(0, 100)).toBe(0);
  expect(feed(0.3, 3)).toBe(0);
  expect(feed(0, 40)).toBe(0);
  expect(feed(0.2, 10)).toBe(0);
  expect(feed(0, 27)).toBe(0);
  expect(feed(0.2, 5)).toBe(0);
  expect(feed(0, 28)).toBe(1);
  expect(feed(0, 40)).toBe(0);
});

const sent = { previousId: "old", text: "What changed?" };
const user = { id: "new", role: "user", text: sent.text, runId: "r", streaming: false };
const answer = { ...user, id: "reply", role: "assistant", text: "Added a test." };
const runs = [{ id: "r", status: "completed" }];

it("reads only the final reply to the spoken turn", () => {
  const messages = [user, answer, { ...answer, runId: "other", text: "Unrelated" }];
  expect(callReply(messages, runs, sent)).toEqual({
    phase: "speak",
    id: "reply",
    text: answer.text,
  });
  expect(callReply(messages, [{ id: "r", status: "running" }], sent).phase).toBe("waiting");
  expect(callReply([{ ...user, id: "old" }, answer], runs, sent).phase).toBe("waiting");
  expect(
    callReply([...messages, { ...user, id: "later", text: "Another turn" }], runs, sent).phase,
  ).toBe("end");
  expect(callReply([user, { ...answer, streaming: true }], runs, sent).phase).toBe("end");
  for (const status of ["failed", "interrupted", "cancelled", "rolled_back"]) {
    expect(callReply(messages, [{ id: "r", status }], sent).phase).toBe("end");
  }
});
