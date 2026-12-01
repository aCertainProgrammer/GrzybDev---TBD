# Gdańsk na dziś — frontend MVP
Node.js 22 LTS (Angular 19.2).

```sh
npm install
npm start
npm run build
```
Open http://localhost:4200. Click Ułóż plan. Mock fixtures are unverified examples, not real events. Map tiles require internet. API mode: edit src/environments/environment.ts; POST /plan is provisional. The contract follows Angular.md rather than the divergent project README. Voice integration is not included. Quick nearby filtering is mock-only; early and indoor update the request. Plan B is displayed, not substituted because its schema lacks timing and coordinates. UI labels are translated, mock event content remains Polish.
