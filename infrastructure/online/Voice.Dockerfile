FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.23.0
COPY . .
RUN pnpm install --frozen-lockfile --prod --filter gcc-voice-token-service

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules /app/node_modules
COPY --from=build --chown=node:node /app/services/voice-token/node_modules /app/services/voice-token/node_modules
COPY --from=build --chown=node:node /app/services/voice-token/src /app/services/voice-token/src
COPY --from=build --chown=node:node /app/services/voice-token/package.json /app/services/voice-token/package.json
USER node
ENV VOICE_BIND_HOST=0.0.0.0
EXPOSE 10000
WORKDIR /app/services/voice-token
CMD ["node", "src/online.js"]
