# syntax=docker/dockerfile:1

FROM rust:1.91-slim-bookworm@sha256:8514999d4786ef12efe89239e86b3d0a021b94b9d35108c8efe6c79ca7dc1a65 AS builder

RUN apt-get update \
    && apt-get install -y --no-install-recommends musl-tools binutils \
    && rm -rf /var/lib/apt/lists/* \
    && case "$(uname -m)" in \
         x86_64)  TARGET="x86_64-unknown-linux-musl" ;; \
         aarch64) TARGET="aarch64-unknown-linux-musl" ;; \
         *) echo "unsupported arch: $(uname -m)" >&2; exit 1 ;; \
       esac \
    && echo "${TARGET}" > /tmp/rust-target \
    && rustup target add "${TARGET}"

ENV RUSTFLAGS="-C target-feature=+crt-static -C relocation-model=static" \
    CC_x86_64_unknown_linux_musl=musl-gcc \
    CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER=musl-gcc \
    CC_aarch64_unknown_linux_musl=musl-gcc \
    CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER=musl-gcc

WORKDIR /app
COPY Cargo.toml Cargo.lock ./

RUN TARGET="$(cat /tmp/rust-target)" \
    && mkdir -p src \
    && echo "fn main() {}" > src/main.rs \
    && echo "" > src/lib.rs \
    && cargo build --release --locked --target "${TARGET}" \
    && rm -rf src \
       "target/${TARGET}/release/vault-server" \
       "target/${TARGET}/release/deps/"*vault_server* \
       "target/${TARGET}/release/.fingerprint/vault-server-"*

ARG VAULT_VERSION=""
ENV VAULT_VERSION=${VAULT_VERSION}

COPY src ./src
RUN TARGET="$(cat /tmp/rust-target)" \
    && touch src/main.rs src/lib.rs \
    && cargo build --release --locked --target "${TARGET}" \
    && install -d -m 0700 -o 10001 -g 10001 /rootfs/data \
    && install -d -m 1777 /rootfs/tmp \
    && install -d -m 0755 /rootfs/usr/local/bin \
    && install -m 0755 "target/${TARGET}/release/vault-server" /rootfs/usr/local/bin/vault-server \
    && ! readelf -l /rootfs/usr/local/bin/vault-server | grep -q INTERP \
    && /rootfs/usr/local/bin/vault-server --version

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
