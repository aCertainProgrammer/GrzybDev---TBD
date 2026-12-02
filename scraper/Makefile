.DEFAULT_GOAL := start
.PHONY: start

start: node_modules/.make-installed
	npm start -- --sources jzg,ug,pg,pfb,kino,escapetime --days 5

node_modules/.make-installed: package.json package-lock.json
	npm ci --no-audit --no-fund
	npm run build
	node -e "require('node:fs').writeFileSync('node_modules/.make-installed', '')"
