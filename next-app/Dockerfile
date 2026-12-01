FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS dependencies
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS build
COPY . .
RUN npm run build

FROM dependencies AS migrate
COPY prisma.config.ts ./
COPY prisma ./prisma
COPY migration ./migration
COPY src/modules/legacy-attendance/normalization.ts ./src/modules/legacy-attendance/normalization.ts
RUN npm run db:generate
USER node
CMD ["npm", "run", "db:migrate"]

FROM build AS runtime-dependencies
RUN npm prune --omit=dev --ignore-scripts

FROM base AS app
ENV NODE_ENV=production
COPY --chown=node:node package.json next.config.ts ./
COPY --from=runtime-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
