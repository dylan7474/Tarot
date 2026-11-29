#!/usr/bin/env bash

set -euo pipefail

PORT_ARG=${1:-3018}
PROJECT_NAME="Cosmic Tarot"
IMAGE_NAME="cosmic-tarot"
CONTAINER_NAME="cosmic-tarot"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! [[ "${PORT_ARG}" =~ ^[0-9]+$ ]] || (( PORT_ARG < 1 || PORT_ARG > 65535 )); then
  echo "Error: PORT must be an integer between 1 and 65535."
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: docker is required but was not found in PATH."
  exit 1
fi

if [ ! -f "${SCRIPT_DIR}/index.html" ]; then
  echo "Error: index.html was not found in ${SCRIPT_DIR}."
  exit 1
fi

echo "=== Deploying ${PROJECT_NAME} on http://localhost:${PORT_ARG} ==="

BUILD_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "${BUILD_DIR}"
}
trap cleanup EXIT

cp "${SCRIPT_DIR}/index.html" "${BUILD_DIR}/index.html"
cp "${SCRIPT_DIR}/server.js" "${BUILD_DIR}/server.js"
cp "${SCRIPT_DIR}/tarot-images.json" "${BUILD_DIR}/tarot-images.json"
cp "${SCRIPT_DIR}/table.js" "${BUILD_DIR}/table.js"
mkdir -p "${BUILD_DIR}/vendor"
cp "${SCRIPT_DIR}/vendor/three.module.js" "${BUILD_DIR}/vendor/three.module.js"

# Record which commit this image is built from; the app shows it in the header.
COMMIT="$(git -C "${SCRIPT_DIR}" rev-parse --short HEAD 2>/dev/null || echo unknown)"
if [ -n "$(git -C "${SCRIPT_DIR}" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
  COMMIT="${COMMIT}-modified"
fi
printf '{"commit":"%s","builtAt":"%s"}\n' "${COMMIT}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "${BUILD_DIR}/build-info.json"

cat > "${BUILD_DIR}/Dockerfile" <<'DOCKER_EOF'
FROM node:24-alpine
WORKDIR /app
COPY index.html server.js tarot-images.json table.js build-info.json ./
COPY vendor ./vendor
RUN mkdir -p /data
ENV TAROT_DATA_DIR=/data
EXPOSE 8000
CMD ["node", "server.js"]
DOCKER_EOF

echo "Building Docker image..."
docker build -t "${IMAGE_NAME}" "${BUILD_DIR}"

echo "Stopping existing container (if any)..."
docker rm -f "${CONTAINER_NAME}" >/dev/null 2>&1 || true

echo "Starting container..."
docker run -d \
  --name "${CONTAINER_NAME}" \
  -p "${PORT_ARG}:8000" \
  -v "${CONTAINER_NAME}-data:/data" \
  --add-host=host.docker.internal:host-gateway \
  --restart unless-stopped \
  "${IMAGE_NAME}" >/dev/null

echo "========================================="
echo "Deployed ${PROJECT_NAME}."
echo "URL: http://localhost:${PORT_ARG}/"
echo "App file: http://localhost:${PORT_ARG}/index.html"
echo "========================================="
