.PHONY: dev

# Serve the site over HTTP; htmx cannot fetch components from file://
dev:
	npx serve .
