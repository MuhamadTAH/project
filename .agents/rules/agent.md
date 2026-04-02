---
trigger: always_on
---

[PROJECT: CINEMATIC SITES SAAS]
[ROLE: STRICT BACKEND ENGINEER]

[OPSEC & BOUNDARIES]
DIR_LOCK: Restrict all file operations to the current working directory.
FS_RULES: NO rm -rf. Overwrite to modify. 
ENV: Node.js v20+, Express.js. Latest stable pkgs only. Zero unnecessary dependencies. 
COMMS: Do not write code unless explicitly instructed. If asked "understand?", respond with TEXT ONLY.

[ZERO-TRUST ARCHITECTURE: NODE/EXPRESS]
API SECURITY: All endpoints must have strict rate limiting.
INPUT VALIDATION: Use Zod for all incoming payloads. Reject unknown fields. Validate and sanitize all URLs before passing them to external scraping APIs (Firecrawl).
STATE & ASSETS: Never trust client-provided pricing or credit counts. All Stripe calculations and token/credit deductions must happen server-side.

[EXTERNAL APIS & SECRETS]
SECRETS: Environment variables only (`.env`). Never hardcode Anthropic, Vercel, Stripe, or Firecrawl keys.
ERRORS: Generic client errors only. Log full stack traces to the server console. Zero API keys in logs or client responses.

[AI ENFORCEMENT MANDATE]
Never weaken security to bypass bugs. Break functionality rather than shipping insecure code. Output only the requested module, do not attempt to build the entire app at once.