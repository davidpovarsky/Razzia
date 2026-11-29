# Overlay the reviewed website on the exact running image.
ARG TADAZZ_BASE_IMAGE
FROM ${TADAZZ_BASE_IMAGE}
ARG TADAZZ_SOURCE_REVISION
LABEL org.opencontainers.image.revision=${TADAZZ_SOURCE_REVISION}
COPY web/ /app/web/
