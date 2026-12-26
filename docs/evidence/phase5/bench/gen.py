"""Genera archivos de carga masiva (CSV o XLSX) sin dependencias externas.

Uso: python gen.py <users|clients> <filas> <csv|xlsx> <salida> <prefijo 100-999> [--with-password]

- ~2 % de filas inválidas (correo mal formado) y ~1 % duplicadas dentro del archivo, para ejercitar los errores.
- El prefijo hace únicos los datos entre ejecuciones (identificación 1PPPNNNNNN, usuario uPPPNNNNNN).
- --with-password: formato de usuarios de v1 (columna password). Desde D-3 esa columna se rechaza.
"""
import sys
import zipfile
from xml.sax.saxutils import escape


def rows(kind, n, prefix, with_password):
    if kind == 'users':
        header = ['username', 'fullname', 'email'] + (['password'] if with_password else []) + ['rol']
    else:
        header = ['nombres', 'apellidos', 'identificacion', 'correo', 'telefono', 'direccion', 'referencia']
    yield header
    for i in range(n):
        k = i - 1 if (i % 100 == 99) else i          # 1 %: repite la fila anterior (duplicado en el archivo)
        bad = i % 50 == 25                            # 2 %: correo inválido
        if kind == 'users':
            user = f'u{prefix}{k:06d}'
            email = f'{user}bench.local' if bad else f'{user}@bench.local'
            yield [user, f'Usuario Carga {k}', email] + (['Bench2026X'] if with_password else []) + ['CAJERO' if k % 2 else 'GESTOR']
        else:
            ident = f'1{prefix}{k:06d}'
            email = f'cliente{ident}bench.local' if bad else f'cliente{ident}@bench.local'
            yield [f'Nombre{k}', f'Apellido{k}', ident, email, f'09{k:08d}', f'Av. de la Carga Masiva {k} y Calle 10',
                   f'Frente al parque número {k} del barrio']


def write_csv(path, data):
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        for r in data:
            f.write(','.join('"' + c.replace('"', '""') + '"' if (',' in c or '"' in c) else c for c in r) + '\n')


def col(i):
    s = ''
    i += 1
    while i:
        i, rem = divmod(i - 1, 26)
        s = chr(65 + rem) + s
    return s


def write_xlsx(path, data):
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml',
                   '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/>'
                   '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                   '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                   '</Types>')
        z.writestr('_rels/.rels',
                   '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
                   '</Relationships>')
        z.writestr('xl/workbook.xml',
                   '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
                   '<sheet name="Datos" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels',
                   '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
                   '</Relationships>')
        with z.open('xl/worksheets/sheet1.xml', 'w') as s:
            s.write(b'<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>')
            for r, values in enumerate(data, start=1):
                cells = ''.join(f'<c r="{col(c)}{r}" t="inlineStr"><is><t>{escape(v)}</t></is></c>' for c, v in enumerate(values))
                s.write(f'<row r="{r}">{cells}</row>'.encode('utf-8'))
            s.write(b'</sheetData></worksheet>')


if __name__ == '__main__':
    kind, n, fmt, out, prefix = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4], int(sys.argv[5])
    data = rows(kind, n, prefix, '--with-password' in sys.argv)
    (write_csv if fmt == 'csv' else write_xlsx)(out, data)
