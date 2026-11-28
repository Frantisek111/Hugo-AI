"""
HUGO Centrum ↔ InterSystems IRIS: malý SQL sidecar s oficiálním ovladačem intersystems-irispython (DB-API).

Spouští ho server HUGO Centra (server/iris/sidecar.ts), poslouchá jen na 127.0.0.1 a chce hlavičku X-Hugo-Token.
Nic neloguje (žádné dotazy, parametry ani hesla).

  GET  /zdravi              -> {"ok": true, "pripojeno": bool}
  POST /sql {"sql", "params"} -> {"ok": true, "sloupce": [...], "radky": [[...], ...]} | {"ok": false, "chyba": "..."}

Prostředí: HUGO_SIDECAR_PORT, HUGO_SIDECAR_TOKEN, IRIS_SQL_HOST, IRIS_SQL_PORT, IRIS_NAMESPACE, IRIS_USER, IRIS_PASS.
"""
import hmac
import json
import os
import sys
import threading
from datetime import date, datetime
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import iris  # intersystems-irispython

PORT = int(os.environ.get("HUGO_SIDECAR_PORT", "47811"))
TOKEN = os.environ.get("HUGO_SIDECAR_TOKEN", "")
MAX_TELO = 2_000_000

_zamek = threading.Lock()
_spojeni = None


def _pripojit():
    global _spojeni
    if _spojeni is None:
        _spojeni = iris.connect(
            os.environ.get("IRIS_SQL_HOST", "localhost"),
            int(os.environ.get("IRIS_SQL_PORT", "1972")),
            os.environ.get("IRIS_NAMESPACE", "USER"),
            os.environ.get("IRIS_USER", "_SYSTEM"),
            os.environ.get("IRIS_PASS", "SYS"),
            timeout=8000,
        )
    return _spojeni


def _zahodit():
    global _spojeni
    try:
        if _spojeni is not None:
            _spojeni.close()
    except Exception:  # noqa: BLE001 – spojení je stejně rozbité
        pass
    _spojeni = None


def _hodnota(v):
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, (bytes, bytearray)):
        return v.decode("utf-8", "replace")
    return v


def _provest(sql, params):
    """Jeden pokus o znovupřipojení, když spojení mezitím spadlo."""
    for pokus in (1, 2):
        try:
            with _zamek:
                spojeni = _pripojit()
                kurzor = spojeni.cursor()
                try:
                    kurzor.execute(sql, params or [])
                    if kurzor.description:
                        sloupce = [d[0] for d in kurzor.description]
                        radky = [[_hodnota(v) for v in r] for r in kurzor.fetchall()]
                    else:
                        sloupce, radky = [], []
                    try:
                        spojeni.commit()
                    except Exception:  # noqa: BLE001 – autocommit
                        pass
                    return {"ok": True, "sloupce": sloupce, "radky": radky}
                finally:
                    kurzor.close()
        except Exception as e:  # noqa: BLE001
            zprava = str(e).splitlines()[0][:300] if str(e) else type(e).__name__
            with _zamek:
                _zahodit()
            if pokus == 2 or "SQLCODE" in zprava:
                return {"ok": False, "chyba": zprava}
    return {"ok": False, "chyba": "neznámá chyba"}


class Obsluha(BaseHTTPRequestHandler):
    def log_message(self, *args):  # žádné logy (dotazy mohou nést data o dětech)
        return

    def _odpoved(self, kod, telo):
        data = json.dumps(telo, ensure_ascii=False).encode("utf-8")
        self.send_response(kod)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _povoleno(self):
        return bool(TOKEN) and hmac.compare_digest(self.headers.get("X-Hugo-Token", ""), TOKEN)

    def do_GET(self):
        if not self._povoleno():
            return self._odpoved(403, {"ok": False, "chyba": "zakázáno"})
        if self.path == "/zdravi":
            vysledek = _provest("SELECT 1", [])
            return self._odpoved(200, {"ok": True, "pripojeno": vysledek["ok"], "chyba": vysledek.get("chyba")})
        return self._odpoved(404, {"ok": False, "chyba": "nenalezeno"})

    def do_POST(self):
        if not self._povoleno():
            return self._odpoved(403, {"ok": False, "chyba": "zakázáno"})
        if self.path != "/sql":
            return self._odpoved(404, {"ok": False, "chyba": "nenalezeno"})
        delka = int(self.headers.get("Content-Length", "0"))
        if delka <= 0 or delka > MAX_TELO:
            return self._odpoved(413, {"ok": False, "chyba": "neplatná velikost"})
        try:
            telo = json.loads(self.rfile.read(delka))
            sql, params = telo["sql"], telo.get("params", [])
        except Exception:  # noqa: BLE001
            return self._odpoved(400, {"ok": False, "chyba": "neplatný požadavek"})
        return self._odpoved(200, _provest(sql, params))


def main():
    if not TOKEN:
        print("Chybí HUGO_SIDECAR_TOKEN.", file=sys.stderr)
        sys.exit(2)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Obsluha)
    print(f"IRIS sidecar poslouchá na 127.0.0.1:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
