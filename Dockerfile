# syntax=docker/dockerfile:1
# ---- build stage: compile the Next.js production bundle ----
FROM node:22-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The db layer is lazy, so the build succeeds with no DATABASE_URL.
RUN npm run build && npm prune --omit=dev

# ---- run stage: minimal runtime, non-root, app listens on 3000 ----
# The host publishes 533:3000 (see docker-compose.yml), so no
# CAP_NET_BIND_SERVICE is needed for the privileged host port.
FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/next.config.ts ./next.config.ts
USER node
EXPOSE 3000
# Direct node invocation so SIGTERM reaches Next.js on `docker stop`.
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3000", "-H", "0.0.0.0"]
