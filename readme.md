# Caption Summarizer AI

Chrome extension for extracting captions from Udemy and YouTube videos, then turning them into structured Markdown study notes with an AI provider.

## Screenshot

![Caption Summarizer AI side panel](https://img1.pic.in.th/images/8d5f5bf1-d78d-452c-834f-6213affe768a.png)

## Features

- Extracts visible Udemy transcript text from course video pages.
- Extracts YouTube captions through multiple fallbacks:
  - YouTube page caption tracks.
  - YouTube `timedtext` endpoint.
  - YouTube transcript panel endpoint.
  - Link-based transcript fallback through `youtubetranscript.video`.
- Generates Markdown summaries from transcript text.
- Supports multiple AI providers:
  - Google Gemini
  - OpenRouter
  - Groq
  - OpenAI
  - Anthropic
- Lets you choose the summary output language.
- Copies transcript/summary text and exports Markdown files.
- Uses a side panel UI with no build step.

## Installation

1. Clone or download this repository.
2. Open Chrome and go to `chrome://extensions`.
3. Enable `Developer mode`.
4. Click `Load unpacked`.
5. Select this project folder.
6. Pin or open the extension from the Chrome toolbar.

## Usage

1. Open a Udemy lecture page or a YouTube video page.
2. Open the extension side panel.
3. Choose `Udemy` or `YouTube`.
4. Open settings and save your AI provider API key and model name.
5. Select the output language.
6. Click `Generate` to summarize the current video transcript.
7. Click `Subtitles` to fetch and display the raw transcript without summarizing.

## AI Provider Setup

The extension stores settings in `chrome.storage.sync`.

Required settings:

- API provider
- API key
- Model name
- Summary language

API keys are stored by Chrome extension storage on the local browser profile. Do not commit secrets into this repository.

## YouTube Transcript Fallbacks

Some YouTube videos return `HTTP 200` with an empty caption body from the normal caption endpoint. This extension tries several strategies before failing:

1. Read caption tracks from the active YouTube page.
2. Fetch captions in JSON3 and XML formats.
3. Fetch captions inside the YouTube tab context.
4. Read YouTube transcript panel data.
5. Use a link-based transcript API fallback.

The final external fallback can intermittently return `502`, so the extension retries before reporting failure.

## Project Structure

| Path | Purpose |
| --- | --- |
| `manifest.json` | Chrome Manifest V3 configuration and permissions. |
| `background.js` | Service worker for side panel behavior. |
| `sidepanel.html` | Side panel markup. |
| `sidepanel.css` | Side panel styles. |
| `sidepanel.js` | Main extension logic, transcript extraction, AI calls, UI state. |
| `sidepanel-utils.js` | Testable helpers for languages, filenames, YouTube parsing, transcript fallbacks. |
| `systemprompt.txt` | Default summarization prompt. |
| `config.json` | Minimal runtime config loaded by the side panel. |
| `tests/sidepanel-utils.test.js` | Node-based helper tests. |
| `icons/` | Extension icons. |
| `PROJECT-CONTEXT.md` | Maintainer context and work history. |

## Development

No build step is required.

Run tests:

```bash
npm test
```

Run syntax checks:

```bash
npm run check
```

Equivalent direct commands:

```bash
node tests/sidepanel-utils.test.js
node --check sidepanel.js
node --check sidepanel-utils.js
```

## Notes

- YouTube transcript extraction depends on unofficial endpoints and page internals. These can change without notice.
- Udemy transcript extraction depends on Udemy's current DOM structure.
- The external transcript fallback is used only after local YouTube methods fail.
- This project is a browser extension, not a hosted web service.

## License

No license has been selected yet. Add a license before publishing if you want to define reuse permissions.
