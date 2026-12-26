# EchoTag Mobile

The EchoTag app for iPhone and Android, built with Expo (React Native) and TypeScript. It talks to the same FastAPI backend as the web app.

- **Home**: your recordings and their status, with lens and topic filters, rename, delete and continue listening.
- **Explore**: find what was said in any recording and jump to that moment, or browse finished recordings by length and topic.
- **Upload**: several audio or video files at once, the microphone, or a link, with the same processing options as the web app.
- **Studio**: opens the recording you had open last.
- **Player**: audio and video, transcript that follows along, chapters, tap to seek, 15-second skips and playback speed.
- **Each recording**: summaries, action items, study, meeting and podcast lenses, Ask, analytics, editing of the transcript, chapters and speakers, clips, share links and exports.
- **Account** (the button at the top right): questions across the library, workspaces, monitoring, live captions, playlists, people, places and dates, compare, vocabulary, podcast feeds, integrations, API keys, webhooks, web sign-ins and the accuracy report.

It has the same dark look as the web app, whatever the phone's own setting.

## Screenshots

| Home | Upload | Processing | Studio |
|---|---|---|---|
| _Screenshot to add_ | _Screenshot to add_ | _Screenshot to add_ | _Screenshot to add_ |

<!-- Save images in docs/screenshots/mobile/ and replace each cell with, for example:
     <img src="../docs/screenshots/mobile/home.png" width="200" alt="Home screen" /> -->

## How it works

```mermaid
flowchart LR
    subgraph Phone ["Phone"]
        Screens["Screens (src/app)"]
        Features["Features (src/features):<br/>connection, library, recorder,<br/>upload, player, recording, live"]
        Client["API client (src/api)"]
        Key[("Secure storage:<br/>API key")]
    end

    subgraph PC ["Your computer"]
        API["FastAPI on 0.0.0.0:8000"]
        Worker["Transcription, chapters<br/>and summaries"]
        Mongo[("MongoDB")]
        Files[("Uploaded audio")]
    end

    Screens --> Features --> Client
    Key --> Client
    Client -- "HTTP /api/v1 with X-API-Key" --> API
    API --> Mongo
    API --> Files
    API --> Worker --> Mongo
```

| Step | Endpoint |
|---|---|
| Sign in | `POST /auth/login`, then `POST /api-keys` for a key of the app's own |
| Check the API key | `GET /auth/me` |
| List recordings | `GET /jobs` |
| Upload audio | `POST /upload` |
| Follow processing | `GET /status/{job_id}`, every 3 seconds until it finishes |
| Load transcript and chapters | `GET /results/{job_id}` |
| Play the audio | `GET /media/{job_id}` |
| Process a failed recording again | `POST /jobs/{job_id}/retry` |
| Live captions | `POST /auth/stream-token`, then `WS /ws/live` |

The other endpoints are in `src/api`, one file per area. Every answer is checked against the shape the app expects before it is used.

## Run it on your phone

The commands work in both Command Prompt and PowerShell. You need Node.js, the backend set up as described in the [main README](../README.md), MongoDB running, and [Expo Go](https://expo.dev/go) on the phone.

### 1. Put the phone and computer on the same network

**Same Wi-Fi.** Run `ipconfig` and note the **IPv4 Address** of your Wi-Fi adapter, for example `192.168.1.10`.

**Computer hotspot.** Use this if the phone can't reach the computer over Wi-Fi, since some routers keep devices apart. In Windows, turn on **Settings > Network & internet > Mobile hotspot** and join it from the phone. The computer's address is then usually `192.168.137.1`.

`localhost` doesn't work here, because on the phone it means the phone itself.

### 2. Start the backend for the network

```
cd backend
.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

`0.0.0.0` accepts connections from other devices. With `127.0.0.1`, only the computer itself can connect. Use this only on a network you trust.

Open `http://<computer address>:8000/health` in the phone's browser. If it doesn't load, the app won't connect either. Check that Windows Firewall allows Python on this network.

### 3. Start the app

```
cd mobile
npm install
copy .env.example .env.local
```

In `.env.local`, put your computer's address in each line that has one, then start Expo:

```
npx expo start
```

Scan the QR code with the iPhone Camera app, or with Expo Go on Android. If scanning doesn't work, open `exp://<computer address>:8081` in Expo Go. On iPhone, Expo Go may ask you to sign in to the same Expo account as on the computer (`npx expo login`).

Restart Expo after changing `.env.local`.

### 4. Sign in

Sign in with the email and password you use in the web app, or create an account. The app then makes an API key for itself and keeps only that, in the phone's secure storage. Your password is not saved. Signing out revokes the key.

You can also paste an API key from the web app's **Settings > API Keys**.

**Google sign-in** is off until both sides have the ID of a Google "Web application" client: `GOOGLE_CLIENT_ID` in `backend/.env`, and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in `eas.json`. Also remove the two `react-native-nitro` packages from `expo.autolinking.exclude` in `package.json`, then build again. It works only in the built Android app, not in Expo Go.

### Quick test

1. Record a few seconds, pause, resume and stop. Listen back, then upload.
2. Open the recording from Home and watch it reach **Ready**.
3. Play it, tap a sentence, and switch to Chapters.
4. Switch the phone to light mode. The app stays dark and easy to read.

## Build an Android APK

The `preview` profile in `eas.json` builds an APK you can install without an app store. The build runs on Expo's servers and needs a free Expo account.

```
cd mobile
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build --platform android --profile preview
```

`init` links the project to your account and adds a project id to `app.json`. When the build finishes, open its link on the Android phone and install it.

**How the APK reaches the backend.** The backend address is written into the app when it is built, from `EXPO_PUBLIC_API_URL` in `eas.json`. `EXPO_PUBLIC_WEB_URL` is the web app's address, used in share links. Your `.env.local` isn't used for this. The default, `http://192.168.137.1:8000`, is the computer hotspot address. For another address, change it and build again. The backend must be running and on the same network as the phone.

**Plain HTTP.** Android 9 and later block unencrypted `http://` traffic by default, and the local backend has no HTTPS certificate. `app.json` therefore sets `usesCleartextTraffic` to `true`. Anyone on the same network could read the traffic, including the API key, so use this build only on a network you trust. For a public server, use an `https://` address and remove that setting.

**What gets uploaded.** `.easignore` in the repository root limits the upload to the `mobile` folder and leaves out `.env` files.

## Good to know

- Recording pauses while the phone is locked or another app is open, and continues when you return. That time isn't recorded.
- Closing the app while recording loses that recording. After you tap **Stop**, it is kept until you upload or discard it.
- Recordings can be up to 4 hours and 500 MB, which are the backend's default limits.
- Live captions are lost if the connection drops before you stop. Record keeps the sound on the phone, so use it for anything important.
- Share links open the web app at your computer's address, so they work only on the same network.
- The app needs a connection to the backend. There is no offline mode.

## Checks

```
npm run typecheck
npm run lint
npm test
```
