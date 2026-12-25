# check=skip=InvalidDefaultArgInFrom
# Only for development
# The Node version comes from .node-version, which CI and Cloudflare Pages also read,
# so every build passes it: --build-arg NODE_VERSION="$(cat frontend/.node-version)".
ARG NODE_VERSION
FROM node:${NODE_VERSION}-slim AS final

# The packages go in /node_modules, where Node also finds them from /app, because
# compose.dev.yaml mounts frontend/ over /app. A volume at /app/node_modules would keep them
# visible too, but Docker would create an empty frontend/node_modules on the host to mount it.
WORKDIR /
COPY package.json package-lock.json ./
RUN npm install -g npm@11.5.2
RUN npm ci

# Both keep node_modules out of the mounted frontend/. `npm install` only updates
# package.json and the lock file, and the next build of this image installs the packages.
# Prettier creates its cache directory in CACHE_DIR, even when it caches nothing.
ENV NPM_CONFIG_PACKAGE_LOCK_ONLY=true
ENV CACHE_DIR=/node_modules/.cache

WORKDIR /app
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev"]
