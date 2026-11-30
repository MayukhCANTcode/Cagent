FROM node:20-alpine

WORKDIR /app

# Build client
COPY client/package*.json ./client/
RUN npm ci --prefix client
COPY client ./client
RUN npm run build --prefix client

# Install server dependencies
COPY server/package*.json ./server/
RUN npm ci --omit=dev --prefix server
COPY server ./server

ENV NODE_ENV=production
EXPOSE 4100

CMD ["npm", "start", "--prefix", "server"]
