# Arcanote

Arcanote - _a blend of arcanum (secret) and note._ - is a quick note sharing application, where the note is unlocked by the receiver when they enter the passcode.

It has 2 pages:
1. The home page is where the user can create and lock a note:
    - The user enters the note and passcode and clicks the generate button
    - The app creates a secret link to the note page, with the locked note in the fragment (after `#`) of the URL, so it is never sent to a server
    - The secret link is copied to the clipboard straight away, and clicking it copies it again
2. The note page shows a scrambled note, which is revealed when the user enters the passcode

The application is a static HTML + CSS + JS app without any backend - completely client run application.

## Development

Pages are composed from static components in `components/` that [htmx](https://htmx.org) fetches at load time, so the site must be served over HTTP. Opening the files directly (`file://`) won't load the components.

```sh
make dev            # serves on http://localhost:3000 and opens it once the server is up
make dev PORT=8080  # or on another port
```

Run the tests (Node's built-in test runner, no npm install needed). The Home page tests drive the real page in headless Chrome, so Chrome must be installed (or set `CHROME_PATH`). The release test fetches the pinned minifiers with `npx`, so it needs network access the first time:

```sh
make test
```

Build the minified release into `dist/` (the same build the Release workflow publishes to the `release` branch), then preview it:

```sh
make release
npx serve dist
```
