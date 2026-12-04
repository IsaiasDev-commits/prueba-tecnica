// La API se consume siempre por la ruta relativa /api:
//  - ng serve: proxy.conf.json la redirige a http://localhost:5000
//  - Docker: nginx la redirige al contenedor de la API
export const environment = {
  apiUrl: '/api',
};
