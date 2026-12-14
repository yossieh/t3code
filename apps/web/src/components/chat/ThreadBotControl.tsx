import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  BOT_LIMITS,
  botMessage,
  hasReservedBotHeading,
  RETIRE_BOT,
  threadBot,
  validBot,
  type ThreadBot,
} from "@t3tools/shared/threadBot";
import { BotIcon, CalendarClockIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useRef, useState } from "react";

import type { Thread } from "../../types";
import { useThreadActions } from "../../hooks/useThreadActions";
import { useQuietThreadProjection } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import { ThreadAutomationsPanel } from "./ThreadAutomationsPanel";

interface BotProps {
  readonly thread: Thread;
  readonly busy: boolean;
  readonly send: (text: string) => Promise<void>;
}

export function ThreadBotControl(props: BotProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const label = gt`Bot profile`;
  return (
    <>
      <SharedTooltipTrigger
        label={label}
        render={
          <Button
            type="button"
            aria-label={label}
            variant="ghost"
            size="icon-sm"
            className="shrink-0 [-webkit-app-region:no-drag]"
            onClick={() => setOpen(true)}
          />
        }
      >
        <BotIcon />
      </SharedTooltipTrigger>
      {open && <BotEditor {...props} close={() => setOpen(false)} />}
    </>
  );
}

function BotEditor(props: BotProps & { close: () => void }) {
  const { thread, close } = props;
  const gt = useGT();
  const target = scopeThreadRef(thread.environmentId, thread.id);
  const projection = useQuietThreadProjection(target)?.projection;
  const profile = projection ? threadBot(projection.messages) : null;
  if (!projection)
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{thread.title}</DialogTitle>
            <DialogDescription>{gt`Waiting for thread history…`}</DialogDescription>
          </DialogHeader>
        </DialogPopup>
      </Dialog>
    );
  return <BotForm {...props} profile={profile} />;
}

function BotForm({
  thread,
  busy,
  send,
  close,
  profile,
}: BotProps & {
  close: () => void;
  profile: ThreadBot | null;
}) {
  const gt = useGT();
  const { environmentId, id: threadId } = thread;
  // A second client can change the target or its permissions while the dialog is open.
  const context = JSON.stringify([
    environmentId,
    threadId,
    thread.projectId,
    thread.worktreePath,
    thread.branch,
    thread.title,
    thread.modelSelection,
    thread.runtimeMode,
    thread.interactionMode,
    profile && botMessage(profile),
  ]);
  const [originalContext] = useState(context);
  const [name, setName] = useState(profile?.name ?? thread.title.slice(0, BOT_LIMITS.name));
  const [role, setRole] = useState(profile?.role ?? "");
  const [memory, setMemory] = useState(profile?.memory ?? "");
  const [pin, setPin] = useState(!profile && !thread.pinnedAt);
  const [saving, setSaving] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [task, setTask] = useState("");
  const [time, setTime] = useState("09:00");
  const [scheduling, setScheduling] = useState(false);
  const pending = useRef(false);
  const { pinThread } = useThreadActions();
  const rename = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const canSchedule = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
  );
  const schedule = useOrchestrationCommand(serverEnvironment.upsertScheduledTask, {
    label: "bot schedule",
  });
  const draft = { name, role, memory };
  const changed = !profile || botMessage(profile) !== botMessage(draft);
  const stale = originalContext !== context;
  const blocked = saving || busy || stale;
  const save = async () => {
    if (blocked || pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      if (scheduling) {
        if (!profile || !canSchedule || !task.trim() || !time) return;
        const result = await schedule({
          environmentId,
          input: {
            title: profile.name + " · " + task.trim().slice(0, 48),
            prompt: task.trim(),
            schedule: { type: "fixed_time", timeOfDay: time },
            enabled: true,
            threadId,
            projectId: thread.projectId,
            threadMode: "continue",
            workspaceStrategy: thread.worktreePath
              ? { type: "existing_worktree", worktreePath: thread.worktreePath }
              : { type: "root" },
            modelSelection: thread.modelSelection,
            runtimeMode: thread.runtimeMode,
            interactionMode: thread.interactionMode,
            creationSource: "web",
          },
        });
        if (result._tag === "Failure") throw new Error(gt`Could not schedule this task.`);
        toastManager.add({ type: "success", title: gt`Daily task scheduled` });
      } else {
        if (!retiring && !validBot(draft)) return;
        if (retiring || changed) await send(retiring ? RETIRE_BOT : botMessage(draft));
        if (!retiring) {
          if (name.trim() !== thread.title) {
            const result = await rename({ environmentId, input: { threadId, title: name.trim() } });
            if (result._tag === "Failure")
              toastManager.add({
                type: "warning",
                title: gt`Profile sent. Rename the thread from its menu.`,
              });
          }
          if (pin && !thread.pinnedAt) {
            const result = await pinThread(scopeThreadRef(environmentId, threadId));
            if (result._tag === "Failure")
              toastManager.add({
                type: "warning",
                title: gt`Profile sent. Pin the thread from its menu.`,
              });
          }
        }
      }
      close();
    } catch (error) {
      toastManager.add({
        type: "error",
        title: error instanceof Error ? error.message : gt`Could not update bot`,
      });
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
    >
      <DialogPopup data-ui className="sm:max-w-lg" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>
            {scheduling
              ? gt`Daily task`
              : retiring
                ? gt`Retire bot?`
                : profile
                  ? gt`Bot profile`
                  : gt`Turn this thread into a bot`}
          </DialogTitle>
          <DialogDescription>
            {scheduling
              ? gt`Runs daily on the environment’s clock. Each run uses the model and permissions this thread has at that time and may consume usage while you’re away.`
              : retiring
                ? gt`Sends a request to stop using the profile. History, pins and scheduled tasks stay in place. Pause tasks below if needed.`
                : gt`Saving sends a message to the agent and renames this thread. Anyone with access can read the profile and its earlier versions. Keep secrets out.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-4">
          {scheduling ? (
            <>
              <label className="grid gap-2 text-sm">
                {gt`What should the bot do?`}
                <Textarea
                  value={task}
                  rows={3}
                  disabled={saving}
                  onChange={(event) => setTask(event.target.value)}
                  placeholder={gt`Summarize open pull requests and flag failing checks.`}
                />
              </label>
              <label className="grid gap-2 text-sm">
                {gt`Time`}
                <Input
                  type="time"
                  value={time}
                  disabled={saving}
                  onChange={(event) => setTime(event.target.value)}
                />
              </label>
            </>
          ) : !retiring ? (
            <>
              <label className="grid gap-2 text-sm">
                {gt`Name`}
                <Input
                  value={name}
                  maxLength={BOT_LIMITS.name}
                  disabled={saving}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label className="grid gap-2 text-sm">
                {gt`Role`}
                <Textarea
                  rows={3}
                  value={role}
                  maxLength={BOT_LIMITS.role}
                  disabled={saving}
                  onChange={(event) => setRole(event.target.value)}
                  placeholder={gt`Review changes for regressions. Explain the risk before suggesting a fix.`}
                />
              </label>
              {hasReservedBotHeading(role) && (
                <p role="alert">{gt`Move the Remember section into the notes field below.`}</p>
              )}
              <label className="grid gap-2 text-sm">
                {gt`Remember in this thread`}
                <Textarea
                  rows={3}
                  value={memory}
                  maxLength={BOT_LIMITS.memory}
                  disabled={saving}
                  onChange={(event) => setMemory(event.target.value)}
                  placeholder={gt`Our release day is Thursday. Lead with customer impact.`}
                />
              </label>
              {!thread.pinnedAt && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={pin}
                    disabled={saving}
                    onChange={(event) => setPin(event.target.checked)}
                  />
                  {gt`Pin this thread in the sidebar`}
                </label>
              )}
              {profile && canSchedule && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={blocked || changed}
                  onClick={() => setScheduling(true)}
                >
                  <CalendarClockIcon />
                  {gt`Add daily task`}
                </Button>
              )}
            </>
          ) : null}
          {profile && !scheduling && (
            <ThreadAutomationsPanel environmentId={environmentId} threadId={threadId} />
          )}
          {stale && !saving ? (
            <p role="alert">{gt`The profile or thread settings changed. Reopen the profile to review them.`}</p>
          ) : scheduling && !canSchedule ? (
            <p role="alert">{gt`You no longer have permission to schedule tasks.`}</p>
          ) : busy ? (
            <p role="status">{gt`Wait for the current turn to finish before saving.`}</p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          {profile && !scheduling && !retiring && (
            <Button
              type="button"
              variant="ghost"
              disabled={blocked}
              onClick={() => setRetiring(true)}
            >{gt`Retire bot`}</Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              if (scheduling) setScheduling(false);
              else if (retiring) setRetiring(false);
              else close();
            }}
          >{gt`Cancel`}</Button>
          <Button
            type="button"
            disabled={
              blocked ||
              (scheduling
                ? !canSchedule || !task.trim() || !time
                : !retiring &&
                  (!validBot(draft) || (!changed && !pin && name.trim() === thread.title)))
            }
            onClick={() => void save()}
          >
            {scheduling ? gt`Schedule daily` : retiring ? gt`Retire bot` : gt`Save profile`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
