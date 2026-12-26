// =====================================================================
// InternetCash · Datos de demostración
// Carga datos ficticios y coherentes para una empresa ecuatoriana de
// telecomunicaciones UTILIZANDO LA API REAL (se aplican todas las reglas
// de negocio: validaciones, turnos, sesiones de caja, contratos, pagos).
//
// - Pensado para el entorno aislado definido en demo/demo.env (API :5100).
// - No modifica ni elimina datos de otros entornos.
// - Nombres, correos (@example.com), teléfonos y cédulas son ficticios:
//   las cédulas se generan con dígito verificador inválido a propósito.
//
// Uso: node demo/seed-demo.mjs   (variables opcionales: API, ADMIN_USER, ADMIN_PASSWORD)
// =====================================================================

const API = process.env.API ?? 'http://localhost:5100';
const ADMIN = [process.env.ADMIN_USER ?? 'admin2025', process.env.ADMIN_PASSWORD ?? 'Admin2025'];
const PASS = 'Demo2025X';

async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${data?.detail ?? data?.message ?? text} ${data?.errors ? JSON.stringify(data.errors) : ''}`);
  return data;
}
const login = async (username, password = PASS) => (await call('POST', '/api/auth/login', null, { username, password })).token;

/** Cédula ficticia: 10 dígitos con formato válido pero dígito verificador incorrecto (no puede ser real). */
function fakeCedula(province, seq) {
  const base = `${String(province).padStart(2, '0')}${String((seq * 7919) % 1000000).padStart(6, '0')}`.slice(0, 8) + String(seq % 6);
  const digits = base.slice(0, 9).split('').map(Number);
  const sum = digits.reduce((s, d, i) => { let v = d * (i % 2 === 0 ? 2 : 1); if (v > 9) v -= 9; return s + v; }, 0);
  const valid = (10 - (sum % 10)) % 10;
  return base.slice(0, 9) + String((valid + 3) % 10);
}

// ---------- Catálogo de demostración ----------
const MANAGERS = [
  { username: 'msalazar01', fullName: 'María Fernanda Salazar', email: 'maria.salazar@example.com' },
  { username: 'dpazmino02', fullName: 'Diego Andrés Pazmiño', email: 'diego.pazmino@example.com' },
];
const CASHIERS = [
  { username: 'cvelez01', fullName: 'Carla Vélez Mora', email: 'carla.velez@example.com' },
  { username: 'jandrade02', fullName: 'Jorge Luis Andrade', email: 'jorge.andrade@example.com' },
  { username: 'pcedeno03', fullName: 'Paola Cedeño Ruiz', email: 'paola.cedeno@example.com' },
  { username: 'aortiz04', fullName: 'Andrés Ortiz Calle', email: 'andres.ortiz@example.com' },
  { username: 'lbenitez05', fullName: 'Lucía Benítez Haro', email: 'lucia.benitez@example.com' },
];
const CASHES = ['Caja 01 · Agencia La Carolina', 'Caja 02 · Agencia La Carolina', 'Caja 03 · Agencia Urdesa', 'Caja 04 · Agencia El Ejido', 'Caja 05 · Agencia Cumbayá'];
const SERVICES = [
  { serviceName: 'Fibra Hogar 100', serviceDescription: 'Fibra óptica residencial simétrica, ideal para streaming y teletrabajo', speedMbps: 100, price: 20, active: true, devices: ['Router WiFi 5', 'ONT GPON'] },
  { serviceName: 'Fibra Hogar 300', serviceDescription: 'Fibra óptica residencial con WiFi 6 para hogares conectados', speedMbps: 300, price: 30, active: true, devices: ['Router WiFi 6', 'ONT GPON'] },
  { serviceName: 'Fibra Plus 600', serviceDescription: 'Alta velocidad para gaming, transmisiones y varios dispositivos', speedMbps: 600, price: 45, active: true, devices: ['Router WiFi 6', 'ONT GPON', 'Repetidor Mesh'] },
  { serviceName: 'Fibra Empresas 1000', serviceDescription: 'Conexión empresarial con IP fija y soporte prioritario', speedMbps: 1000, price: 80, active: true, devices: ['Router empresarial', 'ONT GPON', 'Switch 8 puertos'] },
  { serviceName: 'Fibra Básica 50', serviceDescription: 'Plan de entrada para navegación, redes sociales y clases en línea', speedMbps: 50, price: 17.5, active: true, devices: ['Router WiFi 5', 'ONT GPON'] },
  { serviceName: 'Cobre 20 (descontinuado)', serviceDescription: 'Plan heredado sobre cobre, no disponible para nuevas contrataciones', speedMbps: 20, price: 15, active: false, devices: ['Módem ADSL'] },
];
const CLIENTS = [
  ['Juan Carlos', 'Guamán Pilco', 17, 'Av. Amazonas N34-120 y Atahualpa, Quito', 'Edificio gris frente al parque La Carolina'],
  ['Valeria', 'Zambrano Loor', 13, 'Av. 4 de Noviembre y calle 113, Manta', 'Junto a la farmacia de la esquina, casa celeste'],
  ['Luis Miguel', 'Chiriboga Paz', 17, 'Calle Juan León Mera N23-56, Quito', 'A media cuadra de la plaza Foch, puerta café'],
  ['Andrea', 'Carrión Vásquez', 9, 'Cdla. Kennedy Norte, Mz. 109 villa 12, Guayaquil', 'Diagonal al colegio, casa esquinera blanca'],
  ['Santiago', 'Morales Tapia', 1, 'Av. Remigio Crespo y Federico Proaño, Cuenca', 'Frente a la panadería, segundo piso'],
  ['Gabriela', 'Espinoza Robles', 9, 'Urdesa Central, calle Guayacanes 214, Guayaquil', 'Junto al restaurante de comida típica'],
  ['Fernando', 'Quishpe Toapanta', 17, 'Av. Maldonado S12-45 y Pujilí, Quito', 'Frente a la parada de bus, local de abarrotes'],
  ['Daniela', 'Rivadeneira Ortiz', 17, 'Calle Francisco de Orellana 455, Cumbayá', 'Conjunto residencial Los Arrayanes, casa 8'],
  ['Christian', 'Mendoza Alcívar', 13, 'Av. Reales Tamarindos y Pedro Gual, Portoviejo', 'Junto a la ferretería, portón negro'],
  ['Sofía', 'Valarezo Jaramillo', 11, 'Calle Bolívar 12-40 y Rocafuerte, Loja', 'Casa colonial frente a la iglesia San Sebastián'],
  ['Marco Antonio', 'Herrera Lara', 18, 'Av. Cevallos 08-20 y Quito, Ambato', 'Edificio Torres del Centro, oficina 304'],
  ['Natalia', 'Proaño Villacís', 17, 'Av. 6 de Diciembre N24-150 y Colón, Quito', 'Edificio azul junto a la clínica dental'],
  ['Ricardo', 'Burbano Castro', 10, 'Calle Sucre 4-56 y Pedro Moncayo, Ibarra', 'Frente al parque Pedro Moncayo, casa amarilla'],
  ['Mónica', 'Salinas Freire', 9, 'Samborondón, urbanización La Puntilla, villa 21', 'Garita principal, segunda calle a la derecha'],
];

function log(msg) { console.log('·', msg); }

async function main() {
  const admin = await login(...ADMIN);

  // v2: el listado de usuarios está paginado en el servidor ({ items, totalCount, ... }).
  const existing = await call('GET', '/api/users?search=msalazar01', admin);
  if (existing.totalCount > 0) {
    console.log('El entorno de demostración ya contiene datos (usuario msalazar01). No se realizaron cambios.');
    return;
  }

  // ---------- Catálogo: servicios y cajas ----------
  const services = await call('GET', '/api/services', admin);
  const svc = {};
  for (const [i, def] of SERVICES.entries()) {
    const current = services[i];
    const saved = current ? await call('PUT', `/api/services/${current.serviceId}`, admin, def) : await call('POST', '/api/services', admin, def);
    svc[def.serviceName] = saved;
  }
  log(`Servicios: ${Object.keys(svc).length}`);

  const cashes = await call('GET', '/api/cashes', admin);
  const cash = [];
  for (const [i, name] of CASHES.entries()) {
    const active = i !== 4;
    cash.push(cashes[i]
      ? await call('PUT', `/api/cashes/${cashes[i].cashId}`, admin, { cashDescription: name, active })
      : await call('POST', '/api/cashes', admin, { cashDescription: name, active }));
  }
  log(`Cajas: ${cash.length}`);

  // ---------- Usuarios ----------
  const users = {};
  for (const m of MANAGERS) users[m.username] = await call('POST', '/api/users', admin, { ...m, password: PASS, rolId: 2 });
  for (const c of CASHIERS) users[c.username] = await call('POST', '/api/users', admin, { ...c, password: PASS, rolId: 3 });
  log(`Usuarios: ${MANAGERS.length} gestores y ${CASHIERS.length} cajeros`);

  const gestor = await login('msalazar01');
  const gestor2 = await login('dpazmino02');
  // Registrados por un gestor: quedan pendientes de aprobación del administrador
  await call('POST', '/api/users', gestor, { username: 'sriosvaca06', fullName: 'Santiago Ríos Vaca', email: 'santiago.rios@example.com', password: PASS, rolId: 3 });
  await call('POST', '/api/users', gestor, { username: 'gmenatoro03', fullName: 'Gabriela Mena Toro', email: 'gabriela.mena@example.com', password: PASS, rolId: 2 });
  await call('POST', '/api/users', gestor2, { username: 'ftorres07', fullName: 'Felipe Torres Aguirre', email: 'felipe.torres@example.com', password: PASS, rolId: 3 });
  log('Usuarios pendientes de aprobación: 3');

  // Asignación de cajeros (máximo 2 por caja)
  await call('POST', `/api/cashes/${cash[0].cashId}/users`, gestor, { userId: users.cvelez01.userId });
  await call('POST', `/api/cashes/${cash[0].cashId}/users`, gestor, { userId: users.jandrade02.userId });
  await call('POST', `/api/cashes/${cash[1].cashId}/users`, gestor, { userId: users.pcedeno03.userId });
  await call('POST', `/api/cashes/${cash[1].cashId}/users`, gestor, { userId: users.cvelez01.userId });
  await call('POST', `/api/cashes/${cash[2].cashId}/users`, gestor2, { userId: users.jandrade02.userId });
  log('Asignaciones de cajeros registradas');

  // ---------- Clientes ----------
  const cvelez = await login('cvelez01');
  const clients = [];
  for (const [i, [name, lastName, prov, address, reference]] of CLIENTS.entries()) {
    const first = name.split(' ')[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const last = lastName.split(' ')[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    clients.push(await call('POST', '/api/clients', cvelez, {
      name, lastName, identification: fakeCedula(prov, i + 11), email: `${first}.${last}@example.com`,
      phoneNumber: `09${String(81234567 + i * 104729).slice(0, 8)}`, address, referenceAddress: reference,
    }));
  }
  log(`Clientes: ${clients.length}`);

  // ---------- Operación del día ----------
  const S = name => svc[name].serviceId;
  async function attend(token, gestorToken, cashId, type, work) {
    const turn = await call('POST', '/api/turns', gestorToken, { cashId, attentionTypeId: type });
    await call('POST', `/api/turns/${turn.turnId}/call`, token);
    await work(turn.turnId);
    await call('POST', `/api/turns/${turn.turnId}/finish`, token);
    return turn;
  }
  const contracts = {};
  const hire = async (token, cashId, gestorToken, client, service, method) => attend(token, gestorToken, cashId, 'CS', async turnId => {
    const k = await call('POST', '/api/contracts', token, { turnId, clientId: client.clientId, serviceId: S(service), methodPaymentId: method, termMonths: 12 });
    await call('POST', '/api/payments', token, { turnId, contractId: k.contractId, amount: null, methodPaymentId: null, reference: 'Primera mensualidad' });
    contracts[client.clientId] = k;
  });
  const pay = async (token, cashId, gestorToken, client, method, reference) => attend(token, gestorToken, cashId, 'PS', async turnId => {
    await call('POST', '/api/payments', token, { turnId, contractId: contracts[client.clientId].contractId, amount: null, methodPaymentId: method, reference });
  });

  // Caja 01 · Carla Vélez
  await call('POST', `/api/cashes/${cash[0].cashId}/open`, cvelez);
  const c1 = cash[0].cashId;
  await hire(cvelez, c1, gestor, clients[0], 'Fibra Hogar 300', 1);
  await hire(cvelez, c1, gestor, clients[1], 'Fibra Hogar 100', 3);
  await hire(cvelez, c1, gestor, clients[2], 'Fibra Plus 600', 2);
  await hire(cvelez, c1, gestor, clients[3], 'Fibra Básica 50', 1);
  await hire(cvelez, c1, gestor, clients[4], 'Fibra Empresas 1000', 4);
  await pay(cvelez, c1, gestor, clients[0], 1, 'Mensualidad de diciembre');
  await attend(cvelez, gestor, c1, 'CC', async turnId => {
    const k = await call('POST', `/api/contracts/${contracts[clients[1].clientId].contractId}/change-service`, cvelez, { turnId, newServiceId: S('Fibra Hogar 300') });
    contracts[clients[1].clientId] = k;
  });
  await attend(cvelez, gestor, c1, 'CF', async turnId => {
    await call('POST', `/api/contracts/${contracts[clients[3].clientId].contractId}/change-payment-method`, cvelez, { turnId, methodPaymentId: 4 });
  });
  await attend(cvelez, gestor, c1, 'AC', async turnId => {
    await call('POST', '/api/attentions', cvelez, { turnId, clientId: clients[2].clientId, detail: 'Consulta sobre cobertura de fibra en el nuevo domicilio del cliente.' });
  });
  const noShow1 = await call('POST', '/api/turns', gestor, { cashId: c1, attentionTypeId: 'PS' });
  await call('POST', `/api/turns/${noShow1.turnId}/cancel`, cvelez);
  log('Caja 01: 9 turnos atendidos y 1 anulado');
  await call('POST', '/api/auth/logout', cvelez);

  // Caja 01 · Jorge Andrade (segundo turno de la caja)
  const jandrade = await login('jandrade02');
  await call('POST', `/api/cashes/${c1}/open`, jandrade);
  await hire(jandrade, c1, gestor, clients[5], 'Fibra Hogar 300', 2);
  await hire(jandrade, c1, gestor, clients[6], 'Fibra Hogar 100', 1);
  await pay(jandrade, c1, gestor, clients[4], 4, 'Transferencia mensualidad');
  await attend(jandrade, gestor, c1, 'CA', async turnId => {
    await call('POST', `/api/contracts/${contracts[clients[3].clientId].contractId}/cancel`, jandrade, { turnId, reason: 'Cambio de domicilio fuera del área de cobertura' });
  });
  log('Caja 01 (segundo cajero): 4 turnos atendidos');
  await call('POST', '/api/auth/logout', jandrade);

  // Caja 02 · Paola Cedeño (queda operando la caja para la demostración)
  const pcedeno = await login('pcedeno03');
  const c2 = cash[1].cashId;
  await call('POST', `/api/cashes/${c2}/open`, pcedeno);
  await hire(pcedeno, c2, gestor2, clients[7], 'Fibra Plus 600', 2);
  await hire(pcedeno, c2, gestor2, clients[8], 'Fibra Hogar 100', 1);
  await hire(pcedeno, c2, gestor2, clients[9], 'Fibra Hogar 300', 3);
  await pay(pcedeno, c2, gestor2, clients[7], 2, 'Mensualidad de diciembre');
  await attend(pcedeno, gestor2, c2, 'CC', async turnId => {
    const k = await call('POST', `/api/contracts/${contracts[clients[8].clientId].contractId}/change-service`, pcedeno, { turnId, newServiceId: S('Fibra Plus 600') });
    contracts[clients[8].clientId] = k;
  });
  await attend(pcedeno, gestor2, c2, 'AC', async turnId => {
    await call('POST', '/api/attentions', pcedeno, { turnId, clientId: clients[9].clientId, detail: 'Solicitud de visita técnica por intermitencia en horario nocturno.' });
  });
  const noShow2 = await call('POST', '/api/turns', gestor2, { cashId: c2, attentionTypeId: 'AC' });
  await call('POST', `/api/turns/${noShow2.turnId}/cancel`, pcedeno);
  log('Caja 02: 6 turnos atendidos y 1 anulado');

  // Turnos en cola para la demostración de caja
  for (const [cashId, type, g] of [[c1, 'CS', gestor], [c1, 'PS', gestor], [c1, 'AC', gestor], [c1, 'CF', gestor], [c2, 'PS', gestor2], [c2, 'CS', gestor2]]) {
    await call('POST', '/api/turns', g, { cashId, attentionTypeId: type });
  }
  log('Turnos pendientes en cola: 6');

  // Estados de usuarios y clientes para mostrar la variedad de estados
  await call('PATCH', `/api/users/${users.aortiz04.userId}/status`, admin, { statusId: 'BLO' });
  await call('PATCH', `/api/users/${users.lbenitez05.userId}/status`, admin, { statusId: 'INA' });
  await call('PATCH', `/api/clients/${clients[13].clientId}/status`, cvelez, { active: false }).catch(async () => {
    const t = await login('cvelez01');
    await call('PATCH', `/api/clients/${clients[13].clientId}/status`, t, { active: false });
  });
  log('Estados: 1 cajero bloqueado, 1 inactivo, 1 cliente inactivo');

  console.log(`\nDatos de demostración cargados. Contraseña de los usuarios de demostración: ${PASS}`);
}

main().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
