# Home Calendar 2.2.0 – MagicMirror² (server mode) + MMM-MultiCalendar + MMM-ScreenSize + MMM-HomeInfo + MMM-HomeGate
# Built on the Pi (linux/arm64). The screen is drawn by Chromium on the host in kiosk mode,
# pointed at http://localhost:8080 (MMM-HomeGate; MagicMirror² itself is on 127.0.0.1:8081) – no Electron/GPU inside the container.
FROM node:22-bookworm-slim

# MagicMirror² release, pinned: the 2.2.0 layout and modules are tested against v2.38.0.
ARG MM_VERSION=v2.38.0
ARG HC_VERSION=2.2.0
LABEL org.opencontainers.image.title="Home Calendar" \
      org.opencontainers.image.version="${HC_VERSION}" \
      io.homecalendar.magicmirror="${MM_VERSION}"
ENV NODE_ENV=production \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    MM_DIR=/opt/magic_mirror \
    MMC_DATA_DIR=/opt/magic_mirror/modules/MMM-MultiCalendar/data

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /opt
RUN git clone --depth 1 --branch "${MM_VERSION}" https://github.com/MagicMirrorOrg/MagicMirror.git magic_mirror

WORKDIR /opt/magic_mirror
# Server-only install: skip Electron and dev tooling
RUN (npm run install-mm || npm install --omit=dev --no-audit --no-fund) \
 && npm cache clean --force

COPY modules/ modules/
RUN for m in MMM-MultiCalendar MMM-HomeInfo; do \
      (cd "modules/$m" && npm install --omit=dev --no-audit --no-fund) || exit 1; \
    done \
 && mkdir -p modules/MMM-MultiCalendar/data \
 && npm cache clean --force \
 && echo "${HC_VERSION}" > /opt/magic_mirror/HOME_CALENDAR_VERSION

# defaults; docker-compose mounts the install folder's copies over these
COPY config/config.js config/config.js
COPY config/custom.css config/custom.css

# run as the unprivileged "node" user that the base image provides
RUN chown -R node:node /opt/magic_mirror
USER node

EXPOSE 8080
VOLUME ["/opt/magic_mirror/modules/MMM-MultiCalendar/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/mmc/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "serveronly"]
