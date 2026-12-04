FROM node:24-slim

WORKDIR /app

COPY --chown=node:node package.json ./
COPY --chown=node:node src/server.ts src/callback.ts src/token.ts ./src/

USER node

ENV PORT=8080
EXPOSE 8080

CMD ["node", "src/server.ts"]
