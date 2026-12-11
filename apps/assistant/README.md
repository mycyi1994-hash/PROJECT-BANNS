# Banns assistant (UI prototype)

A phone-size web UI for the Banns personal assistant: white with BNB-style yellow, and a gold diamond mascot. On wide screens it renders inside a phone frame. Runs on mock data in the browser; no API key or backend.

```bash
npm run dev:assistant
```

## Screens

| Screen | What it shows |
| --- | --- |
| Onboarding | Splash, sign-in choices, email, 6-digit code, then name, experience, assets, risk, briefing time and daily approval limit |
| Home | Greeting, suggested prompts, composer with Expert mode and Speak button |
| Chat | Streamed answers, action row (copy, share, rate, read aloud, retry), mode and time |
| Approval card | Anything that moves money waits for a press-and-hold approval |
| Read aloud | Player with pause, ±15 s, speed and time |
| Voice mode | Listening status, camera / mute / speaker / settings controls, Stop |
| Briefing | Upcoming economic events in plain language, watchlist, last week's trading |
| Scheduled tasks | Proactive briefings and alerts with on/off switches |
| Companions | Character picker, then a full-screen companion with side menu and transcript |
| Private chat | Not saved to history; dark composer |
| Settings | General, approval rules (daily limit, new-address approval, post-loss pause), privacy |

Voice uses the browser's speech recognition and synthesis where available (Korean). Where the microphone is unavailable, voice mode plays a scripted utterance so the flow can be seen.
