FROM node:26-bookworm-slim
WORKDIR /app
COPY oracle/package.json oracle/package-lock.json oracle/
RUN cd oracle && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY docs/protocol/check/lib.mjs docs/protocol/check/
COPY oracle/src/domain.ts oracle/src/session.ts oracle/src/tcx.ts oracle/src/service.ts oracle/src/
COPY oracle/tools/sample.ts oracle/tools/
COPY web/server.mjs web/rpc.mjs web/processing.mjs web/inspect.mjs web/issuance.mjs web/auth.mjs web/
COPY web/index.html web/style.css web/app.js web/wallet.js web/release.js web/
ENV NODE_ENV=production PORT=10000
EXPOSE 10000
USER node
CMD ["node","web/server.mjs"]
