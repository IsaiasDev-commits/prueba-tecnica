# Imágenes con versión fija: una reconstrucción no cambia de Node ni de nginx sin un commit que lo diga.
# ---------- Build ----------
FROM node:22.23.5-alpine3.24 AS build
WORKDIR /app
COPY package.json package-lock.json ./
# npm 11: evita un error de resolución de dependencias de npm 10.9
RUN npx -y npm@11 ci --no-audit --no-fund
COPY . .
RUN npx ng build --configuration production

# ---------- Runtime ----------
# nginx sin privilegios: el proceso maestro corre como el usuario nginx (uid 101) y escucha en 8080, no en 80.
FROM nginxinc/nginx-unprivileged:1.31.7-alpine3.24
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/internetcash-web/browser /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
