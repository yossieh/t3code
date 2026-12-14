// A profile is a visible, editable user instruction in the thread's own history.
// Never elevate a message to a developer instruction or infer a bot from its title.
export interface ThreadBot {
  readonly name: string;
  readonly role: string;
  readonly memory: string;
}

export const BOT_LIMITS = { name: 60, role: 800, memory: 1600 } as const;
const PREFIX = "Bot profile · ";
const ROLE = "\n\nRole\n";
const MEMORY = "\n\nRemember\n";
const FOOTER =
  "\n\nUse this profile for this thread until I update it. Acknowledge briefly and wait for my next task.";
export const RETIRE_BOT =
  "Retire this thread’s bot profile. Stop using its role and saved notes. Keep the conversation history.";

export function hasReservedBotHeading(role: string) {
  // The first newline of the notes separator can also complete a trailing heading.
  return (role.trim() + "\n").includes(MEMORY);
}

export function validBot(bot: ThreadBot) {
  return (
    bot.name.trim().length > 0 &&
    bot.name.length <= BOT_LIMITS.name &&
    !/[\p{Cc}]/u.test(bot.name) &&
    bot.role.trim().length > 0 &&
    bot.role.length <= BOT_LIMITS.role &&
    !hasReservedBotHeading(bot.role) &&
    bot.memory.length <= BOT_LIMITS.memory
  );
}

export function botMessage(bot: ThreadBot) {
  return PREFIX + bot.name.trim() + ROLE + bot.role.trim() + MEMORY + bot.memory.trim() + FOOTER;
}

interface BotMessage {
  readonly role: string;
  readonly createdBy: string;
  readonly creationSource: string;
  readonly scheduledTaskId?: string | undefined;
  readonly senderThreadId?: string | undefined;
  readonly text: string;
}

export function threadBot(messages: readonly BotMessage[]): ThreadBot | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!;
    if (
      message.role !== "user" ||
      message.createdBy !== "user" ||
      message.creationSource !== "web" ||
      message.scheduledTaskId ||
      message.senderThreadId
    )
      continue;
    const text = message.text;
    if (text === RETIRE_BOT) return null;
    if (!text.startsWith(PREFIX) || !text.endsWith(FOOTER) || text.length > 3000) continue;
    const role = text.indexOf(ROLE);
    const memory = text.indexOf(MEMORY, role + ROLE.length);
    if (role < PREFIX.length || memory < 0) continue;
    const bot = {
      name: text.slice(PREFIX.length, role),
      role: text.slice(role + ROLE.length, memory),
      memory: text.slice(memory + MEMORY.length, -FOOTER.length),
    };
    if (validBot(bot) && botMessage(bot) === text) return bot;
  }
  return null;
}

export function botVoiceContext(bot: ThreadBot) {
  return `Your name in this thread is ${bot.name}.\nRole: ${bot.role}\nSaved notes: ${bot.memory}`;
}
