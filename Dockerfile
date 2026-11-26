# Insurance Rater Agent — production image (deployed on Render as a Docker web service).
# Build:  docker build -t insurance-rater .
# Run:    docker run -p 3000:3000 --env-file .env.local insurance-rater

# ---- 1. install dependencies (incl. dev deps needed for the build) ----
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- 2. build the Next.js standalone server ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# No secrets are needed at build time: env vars are read at request time.
RUN npm run build

# ---- 3. runtime: Node + OCR tools (poppler's pdftoppm + tesseract) ----
FROM node:22-bookworm-slim AS run
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng poppler-utils ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
# Render injects PORT; server.js listens on it. All state lives in MongoDB Atlas, not in the container.
CMD ["node", "server.js"]
