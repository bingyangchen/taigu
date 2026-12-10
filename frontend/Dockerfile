# check=skip=InvalidDefaultArgInFrom
# Only for development
# The Node version comes from .node-version, which CI and Cloudflare Pages also read,
# so every build passes it: --build-arg NODE_VERSION="$(cat frontend/.node-version)".
ARG NODE_VERSION
FROM node:${NODE_VERSION}-slim AS final
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install -g npm@11.5.2
RUN npm ci
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev"]
