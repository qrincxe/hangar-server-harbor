# Web UI, built as a plain Node server that talks to the panel service on the same origin.
FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile
COPY . .
ENV MINEPANEL_SELF_HOST=1 VITE_MINEPANEL_LIVE=1
RUN bun run build

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/.output ./.output
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
USER node
CMD ["node", ".output/server/index.mjs"]
