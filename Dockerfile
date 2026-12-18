# Zone Out: one container that serves the game and runs the multiplayer server.
#   docker build -t zone-out .
#   docker run -p 8080:8080 -e ZONE_OUT_DEV_PASSWORD=pick-a-password zone-out
# The server has no packages to install, so the image is just Node and the game's files.
FROM node:22-alpine

WORKDIR /app
COPY . .

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

# Hosts like Render set PORT themselves; the server listens on whatever it says.
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- "http://127.0.0.1:${PORT}/health" || exit 1

USER node
CMD ["node", "server/server.js"]
