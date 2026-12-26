// La API se consume siempre por la ruta relativa /api:
//  - ng serve: proxy.conf.json la redirige a http://localhost:5000
//  - Docker: nginx la redirige al contenedor de la API
export const environment = {
  apiUrl: '/api',
  // Zona del negocio: debe ser la de App:TimeZone en Backend/src/InternetCash.Api/appsettings.json (check:arch lo comprueba).
  businessTimeZone: 'America/Guayaquil',
};
