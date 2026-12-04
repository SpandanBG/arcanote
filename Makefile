.PHONY: dev test release

# Serve the site over HTTP; htmx cannot fetch components from file://
dev:
	npx serve .

# Run the unit tests with the built-in Node test runner
test:
	node --test

# Build the minified app into dist/ from an allow-list, so nothing else ever ships
release:
	rm -rf dist
	mkdir dist
	cp -R index.html note.html components js dist/
	npx --yes esbuild@0.28.2 dist/js/*.js --minify --outdir=dist/js --allow-overwrite --log-level=warning
	npx --yes html-minifier-terser@7.2.0 --collapse-whitespace --collapse-boolean-attributes --remove-comments --input-dir dist --output-dir dist --file-ext html
