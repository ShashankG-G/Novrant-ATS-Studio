FROM node:22-slim
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY package*.json ./
RUN npm ci --omit=dev
COPY app ./app
COPY engine ./engine
# Run as an unprivileged user: a bug in the app can then never touch the system
USER node
EXPOSE 8080
CMD ["node", "app/server.js"]
