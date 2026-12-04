# ---------- Build ----------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# npm 11: evita un error de resolución de dependencias de npm 10.9
RUN npx -y npm@11 ci --no-audit --no-fund
COPY . .
RUN npx ng build --configuration production

# ---------- Runtime ----------
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/internetcash-web/browser /usr/share/nginx/html
EXPOSE 80
