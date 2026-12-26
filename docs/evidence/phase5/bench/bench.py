"""Mide cargas masivas contra la API real: tiempo total, memoria del proceso y resultado.

Uso: python bench.py <api> <contenedor_api> <users|clients> <csv|xlsx> <tamaños,separados> <salida.jsonl>
     [--with-password] [--concurrent N]
Variables: ADMIN_USER, ADMIN_PASSWORD.

- Memoria: "anon" de /sys/fs/cgroup/memory.stat del contenedor (memoria anónima, sin caché de archivos), muestreada
  cada ~0,2 s mientras dura la carga; se informa el valor previo y el pico.
- Respuesta 200 (v1, síncrona): el tiempo es el de la petición. Respuesta 202 (v2, en segundo plano): se consulta el
  trabajo hasta que termina y el tiempo es hasta su fin.
"""
import json, os, subprocess, sys, tempfile, threading, time, urllib.request, urllib.error, uuid

GEN = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gen.py')


def call(api, method, path, token=None, body=None, headers=None, raw=None):
    h = dict(headers or {})
    if token: h['Authorization'] = f'Bearer {token}'
    data = raw
    if body is not None:
        data = json.dumps(body).encode(); h['Content-Type'] = 'application/json'
    req = urllib.request.Request(api + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=7200) as r:
            text = r.read().decode() or 'null'
            return r.status, json.loads(text), dict(r.headers)
    except urllib.error.HTTPError as e:
        text = e.read().decode()
        try: return e.code, json.loads(text), dict(e.headers)
        except ValueError: return e.code, text, dict(e.headers)


def login(api, user, pwd):
    s, b, _ = call(api, 'POST', '/api/auth/login', body={'username': user, 'password': pwd})
    assert s == 200, (s, b)
    return b['token']


def anon(container):
    out = subprocess.run(['docker', 'exec', container, 'cat', '/sys/fs/cgroup/memory.stat'], capture_output=True, text=True).stdout
    for line in out.splitlines():
        if line.startswith('anon '): return int(line.split()[1])
    return 0


class Sampler(threading.Thread):
    def __init__(self, container):
        super().__init__(daemon=True); self.container, self.peak, self.stop_ = container, 0, False
    def run(self):
        while not self.stop_:
            self.peak = max(self.peak, anon(self.container)); time.sleep(0.2)


def upload(api, token, kind, path, name):
    # curl y no urllib: si el servidor rechaza el archivo sin leerlo (tamaño), urllib queda bloqueado enviando.
    out = path + '.response.json'
    start = time.perf_counter()
    code = subprocess.run(['curl', '-s', '-m', '7200', '-o', out, '-w', '%{http_code}', '-H', f'Authorization: Bearer {token}',
                           '-F', f'file=@{path};filename={name}', f'{api}/api/{kind}/bulk'], capture_output=True, text=True).stdout
    accepted = time.perf_counter() - start
    s = int(code or 0)
    with open(out, encoding='utf-8') as f: text = f.read()
    os.remove(out)
    try: b = json.loads(text) if text else None
    except ValueError: b = text
    if s == 202:
        job_path = '/api/imports/' + b['id']
        while b.get('status') in ('Queued', 'Running'):
            time.sleep(0.5)
            s2, b, _ = call(api, 'GET', job_path, token=token)
            assert s2 == 200, (s2, b)
    return s, b, accepted, time.perf_counter() - start


def summary(status, body):
    if not isinstance(body, dict): return {'body': str(body)[:200]}
    if 'createdRows' in body:
        return {k: body.get(k) for k in ('status', 'totalRows', 'createdRows', 'failedRows', 'duplicateOf')}
    if 'created' in body:
        return {'totalRows': body['totalRows'], 'createdRows': body['created'], 'failedRows': len(body['errors'])}
    return {'code': body.get('code'), 'detail': body.get('detail')}


def main():
    api, container, kind, fmt, sizes, out = sys.argv[1:7]
    with_pwd = '--with-password' in sys.argv
    concurrent = int(sys.argv[sys.argv.index('--concurrent') + 1]) if '--concurrent' in sys.argv else 1
    admin = login(api, os.environ['ADMIN_USER'], os.environ['ADMIN_PASSWORD'])
    token = admin
    if kind == 'clients':  # la carga de clientes la hace un cajero
        cashier, pwd = f'bench{uuid.uuid4().hex[:6]}1', 'Bench2026X'
        s, b, _ = call(api, 'POST', '/api/users', admin, {'username': cashier, 'fullName': 'Cajero Benchmark',
                       'email': f'{cashier}@bench.local', 'password': pwd, 'rolId': 3})
        assert s == 201, (s, b)
        token = login(api, cashier, pwd)
    tmp = tempfile.mkdtemp()
    for n in [int(x) for x in sizes.split(',')]:
        files = []
        for c in range(concurrent):
            prefix = 100 + (int(time.time() * 1000) + c * 7) % 900
            path = os.path.join(tmp, f'{kind}-{n}-{c}.{fmt}')
            subprocess.run([sys.executable, GEN, kind, str(n), fmt, path, str(prefix)] + (['--with-password'] if with_pwd else []), check=True)
            files.append(path)
        before = anon(container)
        sampler = Sampler(container); sampler.start()
        results = [None] * concurrent
        def run(i): results[i] = upload(api, token, kind, files[i], os.path.basename(files[i]))
        threads = [threading.Thread(target=run, args=(i,)) for i in range(concurrent)]
        start = time.perf_counter()
        for t in threads: t.start()
        for t in threads: t.join()
        wall = time.perf_counter() - start
        sampler.stop_ = True; sampler.join()
        for i, (s, b, accepted, total) in enumerate(results):
            rec = {'kind': kind, 'format': fmt, 'rows': n, 'concurrent': concurrent, 'upload': i, 'fileBytes': os.path.getsize(files[i]),
                   'httpStatus': s, 'responseSeconds': round(accepted, 2), 'totalSeconds': round(total, 2), 'wallSeconds': round(wall, 2),
                   'anonBeforeMB': round(before / 2**20, 1), 'anonPeakMB': round(sampler.peak / 2**20, 1), **summary(s, b)}
            print(json.dumps(rec, ensure_ascii=False), flush=True)
            with open(out, 'a', encoding='utf-8') as f: f.write(json.dumps(rec, ensure_ascii=False) + '\n')
        for p in files: os.remove(p)


if __name__ == '__main__':
    main()
