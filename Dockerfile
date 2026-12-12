FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack install --global pnpm@11.8.0
COPY . .
# Keep dependencies and compiler intermediates out of Docker's small local disk.
RUN --mount=type=tmpfs,target=/work \
    cp -a /app/. /work/ && cd /work && \
    pnpm install --frozen-lockfile --fetch-timeout=300000 --store-dir /work/.pnpm-store && \
    pnpm build && \
    cp -a .next/standalone /app/runtime && \
    cp -a .next/static /app/runtime/.next/static

FROM node:24-bookworm-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3130
COPY --from=build --chown=node:node /app/runtime ./
USER node
EXPOSE 3130
CMD ["node", "server.js"]
