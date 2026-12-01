.DEFAULT_GOAL := start
.PHONY: start

start: node_modules/.make-installed
	npm start -- $(ARGS)

node_modules/.make-installed: package.json package-lock.json
	npm ci --no-audit --no-fund
	node -e "require('node:fs').writeFileSync('node_modules/.make-installed', '')"
