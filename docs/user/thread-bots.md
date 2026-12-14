# Give a thread a recurring role

Open a started thread on web or desktop and choose **Bot profile** in the header. Give the bot a name, a role and optional notes. Select **Save profile** to send those instructions to the agent as an ordinary message. The thread takes the bot’s name. Leave **Pin this thread** selected to find it under **Pinned** on other devices.

For example, give a release reviewer the role “Review checkout changes. Start with what could break for customers.” Add “We ship on Thursdays. Check mobile layouts first.” to its notes.

The profile belongs to this conversation. Everyone who can read the thread can see earlier versions. Keep credentials out of the profile. Editing the profile sends an updated message. Other threads do not inherit the notes automatically. The normal limits on agent context, history loading, compaction and fresh sessions still apply.

## Schedule work

Reopen **Bot profile**, select **Add daily task**, enter the task and choose the time on the environment’s clock. **Schedule daily** starts a recurring schedule in this thread with its current model, workspace and permission mode. The environment needs to be running. Each run can consume provider usage.

Pause or run tasks from the profile. Use **Settings → Scheduled tasks** to change the schedule or delete it. **Retire bot** tells the agent to stop using the profile and removes it from future call setup. It leaves earlier messages, the thread name, pins and schedules in place.

## Talk to your bot

In a thread with a live, voice-capable Codex session, select the waveform next to the dictation microphone. If the session expired, send a short text first. Allow microphone access when prompted. Remote connections require HTTPS.

Calls stream audio between your device and OpenAI. The latest saved profile is supplied as user context when a call begins. Captions are temporary. Work handed to the coding agent becomes part of the thread. You can speak while it works.

Use the microphone to mute, the arrow to adjust playback volume and **End call** to disconnect. Changing microphone preferences ends the call. Changes to the profile apply to the next call. Ending a call leaves work already running in the thread alone.

Other providers can use text profiles and schedules. Their regular dictation button still writes a draft.
