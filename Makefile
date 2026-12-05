.PHONY: dev test release

PORT ?= 3000

# Serve the site over HTTP (htmx cannot fetch components from file://) and open it in the
# browser once the server answers, giving up after about 30 seconds
dev:
	@(for i in $$(seq 150); do \
		curl -sf -o /dev/null http://localhost:$(PORT) && { open http://localhost:$(PORT) 2>/dev/null || xdg-open http://localhost:$(PORT); break; }; \
		sleep 0.2; \
	done) &
	npx serve . --listen $(PORT) --no-port-switching

# Run the unit and browser tests with the built-in Node test runner.
# The browser tests need Chrome and WebSocket, which Node before 22.4 keeps behind a flag.
# Each test file drives its own headless Chrome, so run 4 at a time: more only slows them all on a busy machine.
# A test or test file that hangs fails after 60 seconds instead of keeping the run stuck.
test:
	node $$(node -e WebSocket 2>/dev/null || echo --experimental-websocket) --test --test-concurrency=4 --test-timeout=60000 'test/*.test.js'

# Build the minified app into dist/ from an allow-list, so nothing else ever ships
release:
	rm -rf dist
	mkdir dist
	cp -R index.html note.html components css js robots.txt sitemap.xml llms.txt dist/
	cp favicon.ico favicon-16x16.png favicon-32x32.png apple-touch-icon.png android-chrome-192x192.png android-chrome-512x512.png site.webmanifest dist/
	npx --yes esbuild@0.28.2 dist/js/*.js dist/css/*.css --minify --outdir=dist --outbase=dist --allow-overwrite --log-level=warning
	npx --yes html-minifier-terser@7.2.0 --collapse-whitespace --collapse-boolean-attributes --remove-comments --input-dir dist --output-dir dist --file-ext html
