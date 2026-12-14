FROM node:24-bookworm-slim AS dashboard
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts LICENSE ./
COPY web/ web/
COPY shared/ shared/
COPY .agents/plugins/ .agents/plugins/
COPY plugins/tovahive/ plugins/tovahive/
RUN npm run build:web

FROM rust:1-bookworm AS server
WORKDIR /build
COPY Cargo.toml Cargo.lock LICENSE ./
COPY server/ server/
COPY --from=dashboard /build/dist/ dist/
RUN cargo build --release --locked --features dashboard

FROM debian:bookworm-slim
WORKDIR /app
# Preserve volume ownership across image upgrades.
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 1000 tovahive && useradd --no-create-home -u 1000 -g 1000 tovahive \
    && install -d -m 0700 -o tovahive -g tovahive /var/lib/tovahive/db
COPY --from=server /build/target/release/tovahive /usr/local/bin/tovahive
COPY LICENSE ./
COPY ops/admin.sh ops/
ENV TOVAHIVE_DB=/var/lib/tovahive/db/tovahive.sqlite TOVAHIVE_BIND=0.0.0.0 TOVAHIVE_LOCAL_SETUP=1
USER tovahive
EXPOSE 3302
CMD ["tovahive"]
