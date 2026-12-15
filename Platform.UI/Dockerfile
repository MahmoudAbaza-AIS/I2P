# Runtime image — expects a local `npm run build` into dist/platform-ui/browser/.
# Uses the local nginx image to avoid pulling node:24 when registry access is flaky.
FROM nginx:1.27-alpine AS final
WORKDIR /usr/share/nginx/html

RUN rm -rf /usr/share/nginx/html/*
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY dist/platform-ui/browser/ ./
COPY public/config.json ./config.json

EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
CMD ["nginx", "-g", "daemon off;"]
