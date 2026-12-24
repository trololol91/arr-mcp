# The runner image for scripts/e2e.sh: Playwright's image (Chromium and its system libraries), the
# packages and the suite. Its tag must match @playwright/test in package.json (e2e.sh checks).
FROM mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe
WORKDIR /work
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
COPY e2e ./e2e
