# ---- build the web app
# The web app is plain static files, so build it once on the native
# platform (no slow CPU emulation for the ARM image).
FROM --platform=$BUILDPLATFORM node:22-alpine AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---- pmtiles CLI, used to cut the Edinburgh map out of the Protomaps build.
# Cross-compiled natively for the target platform (pure Go, no emulation).
FROM --platform=$BUILDPLATFORM golang:1.25-alpine AS pmtiles
ARG TARGETOS TARGETARCH
ARG PMTILES_VERSION=v1.31.2
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
      go install -trimpath -ldflags="-s -w" github.com/protomaps/go-pmtiles@${PMTILES_VERSION} \
 && mkdir -p /out && cp "$(find /go/bin -type f -name go-pmtiles | head -1)" /out/pmtiles

# ---- runtime
FROM node:22-alpine
RUN apk add --no-cache tzdata
ENV NODE_ENV=production \
    TZ=Europe/London \
    PORT=8787 \
    DATA_DIR=/data \
    WEB_DIR=/app/web/build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server/src ./src
COPY --from=web /app/web/build /app/web/build
COPY --from=pmtiles /out/pmtiles /usr/local/bin/pmtiles
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8787/api/health >/dev/null || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
