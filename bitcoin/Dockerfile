# The prover/verifier toolbox: Linux x86_64 with the RISC Zero toolchain.
# (rzup does not support Intel Macs, and Groth16 proving needs x86 Linux anyway.)
FROM rust:1.91-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends jq && rm -rf /var/lib/apt/lists/*
RUN curl -L https://risczero.com/install | bash
ENV PATH="/root/.risc0/bin:${PATH}"
RUN rzup install rust && rzup install cpp && rzup install risc0-groth16
# Groth16 compression runs in a sibling container, so we need the docker CLI.
COPY --from=docker:28-cli /usr/local/bin/docker /usr/local/bin/docker
WORKDIR /demo
ENV CARGO_TARGET_DIR=/target
