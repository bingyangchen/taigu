FROM taigutw/frontend:dev AS frontend

FROM taigutw/api-server:dev
# VS Code passes signing requests to the host's GPG agent only if gpg is installed here.
RUN apt-get update && \
    apt-get install -y --no-install-recommends gpg && \
    rm -rf /var/lib/apt/lists/*
# Copied instead of installed, so that the versions of Node and npm are set only in
# frontend/.node-version and frontend/Dockerfile, and the packages are the ones the
# frontend container uses.
COPY --from=frontend /usr/local/bin/node /usr/local/bin/
COPY --from=frontend /usr/local/lib/node_modules /usr/local/lib/node_modules
COPY --from=frontend /node_modules /node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && \
    ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
# frontend/Dockerfile explains both settings.
ENV NPM_CONFIG_PACKAGE_LOCK_ONLY=true
ENV CACHE_DIR=/node_modules/.cache
