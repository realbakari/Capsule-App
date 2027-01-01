# Built from packages/remote: docker build -f relay/Dockerfile .
FROM node:26-alpine
WORKDIR /relay
COPY src/relay.ts src/
COPY relay/serve.mjs relay/
USER node
CMD ["node", "relay/serve.mjs"]
