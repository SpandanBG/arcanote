# Arcanote

Arcanote - _a blend of arcanum (secret) and note._ - is a quick note sharing application, where the note is unlocked by the receiver when they enter the passcode.

It has 2 pages:
1. The home page is where the user can create and lock a note:
    - The user enters the note and passcode and clicks the generate button
    - The app creates a secret link to the note page, with the locked note in the fragment (after `#`) of the URL, so it is never sent to a server
2. The note page shows a scrambled note, which is revealed when the user enters the passcode

The application is a static HTML + CSS + JS app without any backend - completely client run application.

## Development

Pages are composed from static components in `components/` that [htmx](https://htmx.org) fetches at load time, so the site must be served over HTTP. Opening the files directly (`file://`) won't load the components.

```sh
make dev
```

Run the unit tests (Node's built-in test runner, no npm install needed):

```sh
make test
```
