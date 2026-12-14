import { strict as assert } from "node:assert";
import { it } from "vite-plus/test";
import { botMessage, botVoiceContext, RETIRE_BOT, threadBot, validBot } from "./threadBot.ts";

const bot = {
  name: "Release desk",
  role: "Summarize the release.\nFlag risks.",
  memory: "Thursday · שלום",
};
const message = { role: "user", createdBy: "user", creationSource: "web", text: botMessage(bot) };

it("recovers the last profile from thread history and honors retirement", () => {
  const next = { ...bot, memory: "" };
  const history = [message, { ...message, text: botMessage(next) }];
  assert.deepEqual(threadBot(history), next);
  assert.equal(threadBot([...history, { ...message, text: RETIRE_BOT }]), null);
  assert.deepEqual(threadBot([...history, { ...message, text: RETIRE_BOT }, message]), bot);
  assert.equal(botVoiceContext(bot).includes(bot.memory), true);
});

it("does not take a bot identity from automated runs, copied text or malformed profiles", () => {
  for (const change of [
    { role: "assistant" },
    { createdBy: "agent" },
    { creationSource: "mcp" },
    { scheduledTaskId: "job" },
    { senderThreadId: "sender" },
    { text: "example: " + message.text },
    { text: message.text.slice(0, -1) },
  ])
    assert.equal(threadBot([{ ...message, ...change }]), null);
  assert.equal(validBot({ ...bot, role: " " }), false);
  assert.equal(validBot({ ...bot, memory: "x".repeat(1601) }), false);
  assert.equal(validBot({ ...bot, name: "two\nlines" }), false);
});

it("keeps the role and notes separate at the heading boundary", () => {
  for (const role of ["Review\n\nRemember", "Review\n\nRemember  ", "Review\n\nRemember\nnotes"]) {
    assert.equal(validBot({ ...bot, role }), false);
  }
  const profile = { ...bot, role: "Review\nRemember", memory: "First\n\nRemember\nSecond" };
  assert.deepEqual(threadBot([{ ...message, text: botMessage(profile) }]), profile);
});

it("ignores automated attempts to replace or retire an existing bot", () => {
  for (const source of [
    { scheduledTaskId: "job" },
    { senderThreadId: "sender" },
    { createdBy: "agent" },
    { creationSource: "mcp" },
    { role: "assistant" },
  ]) {
    for (const text of [RETIRE_BOT, botMessage({ ...bot, name: "Replacement" })]) {
      assert.deepEqual(threadBot([message, { ...message, ...source, text }]), bot);
    }
  }
});
