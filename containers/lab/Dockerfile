# Lab trial image: the dev container image plus offline Vite/React dependencies and Chromium for self-check screenshots.
# Build from the pi-mobile repo root: docker build -f containers/lab/Dockerfile -t pi-mobile-lab:1 containers/lab
FROM pi-mobile-dev:1
COPY frontend-base/package.json frontend-base/package-lock.json /opt/lab-deps/
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends chromium fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb \
  && cd /opt/lab-deps && npm ci --ignore-scripts --no-audit --no-fund \
  && chmod -R a+rX /opt/lab-deps
