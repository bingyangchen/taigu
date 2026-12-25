FROM taigutw/frontend:dev AS frontend

FROM taigutw/api-server:dev
# Copied instead of installed, so that the versions of Node and npm are set only in
# frontend/.node-version and frontend/Dockerfile.
COPY --from=frontend /usr/local/bin/node /usr/local/bin/
COPY --from=frontend /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && \
    ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
