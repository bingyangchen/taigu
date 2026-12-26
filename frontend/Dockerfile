# check=skip=InvalidDefaultArgInFrom
# Only for development
# The Node version comes from .node-version, which CI and Cloudflare Pages also read,
# so every build passes it: --build-arg NODE_VERSION="$(cat frontend/.node-version)".
ARG NODE_VERSION
FROM node:${NODE_VERSION}-slim AS final

# Install the packages in /node_modules instead of /app/node_modules, because
# compose.dev.yaml mounts frontend/ on /app, which hides everything the image has there.
# Mounting a volume on /app/node_modules would also keep the packages visible, but Docker
# would create an empty frontend/node_modules on the host as the volume's mount point.
WORKDIR /
COPY package.json package-lock.json ./
RUN npm install -g npm@11.5.2
RUN npm ci

# Without these, npm and Prettier would create frontend/node_modules on the host, and Node
# would use the packages npm installs there instead of the ones in this image.
ENV NPM_CONFIG_PACKAGE_LOCK_ONLY=true
ENV CACHE_DIR=/node_modules/.cache

WORKDIR /app
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev"]
