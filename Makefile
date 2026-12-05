.PHONY: dev test release

# Serve the site over HTTP; htmx cannot fetch components from file://
dev:
	npx serve .

# Run the unit and browser tests with the built-in Node test runner.
# The browser tests need Chrome and WebSocket, which Node before 22.4 keeps behind a flag.
test:
	node $$(node -e WebSocket 2>/dev/null || echo --experimental-websocket) --test 'test/*.test.js'

# Build the minified app into dist/ from an allow-list, so nothing else ever ships
release:
	rm -rf dist
	mkdir dist
	cp -R index.html note.html components js dist/
	npx --yes esbuild@0.28.2 dist/js/*.js --minify --outdir=dist/js --allow-overwrite --log-level=warning
	npx --yes html-minifier-terser@7.2.0 --collapse-whitespace --collapse-boolean-attributes --remove-comments --input-dir dist --output-dir dist --file-ext html
