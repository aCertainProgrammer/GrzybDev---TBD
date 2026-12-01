.DEFAULT_GOAL := start
.PHONY: start

start: node_modules/.make-installed
	npm start

node_modules/.make-installed: package.json package-lock.json
	npm ci --no-audit --no-fund
	node -e "require('node:fs').writeFileSync('node_modules/.make-installed', '')"

.PHONY: setup routing
routing:
	node scripts/wait-for-otp.mjs --check-enabled
	docker compose up --build -d otp
	node scripts/wait-for-otp.mjs

setup: node_modules/.make-installed
	npm run data:download
	docker compose build otp
	docker compose stop otp
	docker compose run --rm otp-build
