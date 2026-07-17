# Interview Profiling — iPhone (Capacitor)

A Capacitor iOS rewrite of the Interview Transcription & Applicant Profiling
web app. Recorded interview audio is turned into a timestamped transcript and
a structured applicant profile — **entirely on the iPhone**. There is no
server, no API key, and no network call: transcription uses Apple's Speech
framework with on-device recognition required, and profile extraction runs on
**Apple's on-device foundation model (Apple Intelligence)** via the
Foundation Models framework.

> **Sensitive data:** this app stores health, legal, and demographic
> information. Everything — audio, database, transcripts, AI extraction —
> stays in the app's private container on the device.

---

## What changed from the original

| Original (web app) | This app (iPhone) |
| --- | --- |
| FastAPI + SQLAlchemy + SQLite backend | Local JSON store in the app container (`src/lib/store.js`) |
| Upload audio in the browser | Record with the iPhone mic, or import from the Files app |
| Whisper transcription (GPU) | Apple Speech framework, on-device (`SFSpeechRecognizer`) |
| pyannote speaker diarization | Not available on-device — segments split on pauses; speakers assigned manually in the UI |
| Claude API profile extraction | **Apple Foundation Models** (the iPhone's built-in AI model), guided generation into the same schema |
| Thread-pool job runner + HTTP polling | In-app async jobs + store change notifications |
| React + Vite + Tailwind frontend | Same stack, adapted for mobile, wrapped in Capacitor |

Kept intact: the data model (applicants → interviews → transcript/profile),
statuses and custom labels, search/filter/sort, speaker rename + applicant
marking, tap-to-seek audio playback synced to the transcript, and the
"extract into a schema, never guess" profile approach where uncovered fields
come back as *"not mentioned"* with supporting evidence quotes.

---

## Architecture

```
src/                        React UI (runs in the Capacitor WebView)
  lib/store.js              on-device data layer (replaces the whole backend):
                            JSON db + audio files via @capacitor/filesystem,
                            async jobs, change notifications
  lib/native.js             bridge to the InterviewNative plugin
  lib/nativeWeb.js          browser stub (canned interview + profile) so
                            `npm run dev` exercises the full flow
  components/               list, detail, new-interview sheet (record/import),
                            transcript, profile card
ios/App/App/
  InterviewNativePlugin.swift   Capacitor plugin: on-device speech-to-text
                                (word timings grouped into pause-split segments)
  ProfileExtractor.swift        Apple Intelligence profile extraction:
                                @Generable schema mirroring the original
                                ApplicantProfile, LanguageModelSession guided
                                generation, availability reporting
  MainViewController.swift      registers the plugin with the bridge
```

The header badges show what the current device actually supports
(on-device speech; Apple Intelligence ready / off / unsupported).

---

## Requirements

- **To build:** a Mac with Xcode 26+ (for the Foundation Models SDK),
  CocoaPods, and Node 20+.
- **To run the AI profile creator:** an Apple Intelligence–capable iPhone
  (iPhone 15 Pro or later) on iOS 26+, with Apple Intelligence enabled.
  On other devices the app still records/transcribes; profile extraction
  reports itself unavailable.
- Transcription needs iOS's on-device speech model for your locale
  (Settings → General → Keyboard → Dictation usually pre-downloads it).

## Build & run

```bash
npm install
npm run build          # build the web bundle into dist/
npx cap sync ios       # copy web assets + pod install
npx cap open ios       # open in Xcode
```

In Xcode: select your team for signing, pick your iPhone, and run.
The app builds even with an older SDK — the Foundation Models code is gated
behind `#if canImport(FoundationModels)` / `@available(iOS 26, *)` — but
profile extraction then reports itself unavailable at runtime.

### Browser preview (no Mac needed)

```bash
npm run dev
```

Runs the same UI with a stub pipeline (deterministic sample transcript and
profile, mirroring the original project's stub backend) so the full
upload → transcript → rename → extract flow can be validated anywhere.

---

## Notes & limitations (v1)

- **No automatic diarization.** Apple's on-device speech stack does not
  separate speakers. The transcript is split into segments on pauses and
  attributed to "Speaker 1"; rename speakers and mark the applicant in the
  transcript's *Edit speakers* panel before extracting a profile.
- **On-device only, by design.** `requiresOnDeviceRecognition` is forced on;
  if the device/locale can't transcribe locally the job fails rather than
  falling back to Apple's servers.
- **Context window.** The on-device foundation model has a small context
  window; very long transcripts are truncated (~12k chars) before extraction.
  The model may also decline transcripts via its built-in guardrails — the
  error is surfaced in the job status.
- **Long recordings.** `SFSpeechRecognizer` file transcription is most
  reliable for recordings up to a few minutes. For long interviews consider
  splitting audio (or migrating to the iOS 26 `SpeechAnalyzer` API — a natural
  follow-up).
- Web preview stores audio in memory only (not persisted across reloads);
  on the device everything persists in the app container.
