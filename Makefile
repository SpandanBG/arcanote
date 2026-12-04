.PHONY: dev test

# Serve the site over HTTP; htmx cannot fetch components from file://
dev:
	npx serve .

# Run the unit tests with the built-in Node test runner
test:
	node --test
