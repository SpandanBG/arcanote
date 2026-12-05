# Pages are composed from static components fetched with htmx

Each page is a thin shell that pulls in static HTML components from `components/` with htmx (`hx-get` + `hx-trigger="load"` + `hx-swap="outerHTML"`, relative paths). We chose this over hand-written full pages or a static-site generator so shared pieces are written once, each component stays small and is edited on its own, and there's still no build step. htmx is pinned and loaded from jsDelivr with an SRI hash.

## Consequences

The site only works over HTTP (`file://` blocks the fetches), and components show up just after the page loads instead of being in the initial HTML.

The source runs as-is in development, with no build step. A release only copies the app and minifies each file in place (`make release`), so it keeps the same file layout and component paths. It never bundles or inlines components.

Not everything shared is a component: the theme and layout used by every page (the colour tokens, fonts, background, the column, field sizing, text wrapping, and controls that several components share, such as the Passcode field's eye button) are one stylesheet that each page links directly, so they apply before any component arrives. The brand header is in each page shell for the same reason. A component's own rules stay in its `<style>`, using the stylesheet's colour tokens.
