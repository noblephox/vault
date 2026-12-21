# syntax=docker/dockerfile:1

FROM rust:1.91-alpine@sha256:45c1c35cd364b8055e9e86f8ecd3e8c874b2dcb658d8a4f94b5d111aa0d651a2 AS builder

RUN apk add --no-cache musl-dev gcc

ENV RUSTFLAGS="-C target-feature=+crt-static"

WORKDIR /app
COPY Cargo.toml Cargo.lock ./

RUN mkdir -p src \
    && echo "fn main() {}" > src/main.rs \
    && echo "" > src/lib.rs \
    && cargo build --release --locked \
    && rm -rf src target/release/vault-server target/release/deps/*vault_server* target/release/.fingerprint/vault-server-*

ARG VAULT_VERSION=""
ENV VAULT_VERSION=${VAULT_VERSION}

COPY src ./src
RUN touch src/main.rs src/lib.rs \
    && cargo build --release --locked \
    && install -d -m 0700 -o 10001 -g 10001 /rootfs/data \
    && install -d -m 1777 /rootfs/tmp \
    && install -d -m 0755 /rootfs/usr/local/bin \
    && install -m 0755 target/release/vault-server /rootfs/usr/local/bin/vault-server \
    && ! readelf -l /rootfs/usr/local/bin/vault-server | grep -q INTERP

FROM scratch

COPY --from=builder /rootfs/ /

USER 10001:10001
ENV VAULT_BIND=0.0.0.0:8080
ENV VAULT_DB_PATH=/data/vault.db
ENV TMPDIR=/tmp
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["/usr/local/bin/vault-server", "--healthcheck"]

ENTRYPOINT ["/usr/local/bin/vault-server"]
