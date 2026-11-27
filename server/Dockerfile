# Free to run on any Docker host (for example an Oracle Cloud Always Free VM).
FROM node:20-alpine
WORKDIR /app
COPY . .
ENV PORT=8787 STATIC=on DATA=/data/data.json
VOLUME ["/data"]
EXPOSE 8787
CMD ["node", "server/server.js"]
