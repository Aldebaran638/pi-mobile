# Lab trial runtime

- `frontend-base/` is the frozen React + Vite practice project copied into each trial workspace by `server/lab-start.mts`.
- `extensions/lab-tools.ts` registers the in-container self-check tools (`lab_build`, `lab_check`, `lab_screenshot`); image reading uses Pi's built-in `read` on the screenshot path. `server/lab-env.mts` installs it and removes the phone collaboration extensions from trial containers.
- `mock/` holds the scripted loopback providers used only by isolated tests (`mode: "mock"` with `PI_MOBILE_LAB_MOCK=1`) plus `provider-proxy.mjs`: every provider request (retries and compaction included) passes through this loopback budget gateway, which enforces request/token limits, stops new requests when usage is unknown, and forwards real runs through the container egress gateway.
- Build `pi-mobile-lab:1` from this directory (`docker build -f Dockerfile -t pi-mobile-lab:1 .`) to get `/opt/lab-deps/node_modules` and Chromium. `server/lab-env.mts` prefers that image and falls back to `pi-mobile-dev:1` (build and screenshot then report a readable failure).
