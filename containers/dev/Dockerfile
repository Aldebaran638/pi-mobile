# Dev container: Pi Agent + offline-testable sample project. No host mounts or credentials.
# The base image already ships git, python3, pip and iptables, so the build needs no network.
# (The base was built once with `docker run` + apt while the network cooperated, then committed,
# because the buildkit network is flaky and cannot be relied on for apt at build time.)
FROM pi-mobile-dev-base:1

COPY bundle /opt/pi
COPY pi /usr/local/bin/pi
COPY pi-config /opt/pi-config
COPY example-app /opt/example-app
COPY entrypoint.sh /usr/local/bin/pi-dev-entrypoint
RUN chmod 755 /usr/local/bin/pi /usr/local/bin/pi-dev-entrypoint \
  && chmod -R a+rX /opt/pi /opt/pi-config /opt/example-app \
  && mkdir -p /workspace /home/node/.pi/agent \
  && chown -R node:node /workspace /home/node/.pi /opt/pi /opt/pi-config /opt/example-app

ENV HOME=/home/node
WORKDIR /workspace
ENTRYPOINT ["/usr/local/bin/pi-dev-entrypoint"]
CMD ["sleep", "infinity"]
