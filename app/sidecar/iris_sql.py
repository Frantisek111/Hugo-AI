"""SQL pro HUGO Centrum přes soukromé roury procesu. Jeden řádek UTF-8 na dotaz a odpověď."""
import json
import os
import re
import sys
from contextlib import redirect_stdout, suppress
from datetime import date, datetime
from decimal import Decimal

MAX_TELO = 2_000_000  # bajty bez LF, stejné jako v server/iris/sidecar.ts


class _TabulkaExistuje(Exception):
    """Jediný rozlišený stav pro opakovanou přípravu tabulky vektory.ts."""


def _pripojit():
    import iris  # intersystems-irispython

    return iris.connect(
        os.environ["IRIS_SQL_HOST"],
        int(os.environ["IRIS_SQL_PORT"]),
        os.environ["IRIS_NAMESPACE"],
        os.environ["IRIS_USER"],
        os.environ["IRIS_PASS"],
        timeout=8000,
    )


def _hodnota(v):
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, (bytes, bytearray)):
        return v.decode("utf-8", "replace")
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    raise ValueError()


def _json(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")


def _vysledek(kurzor, cislo):
    sloupce = [d[0] for d in kurzor.description] if kurzor.description else []
    if not all(isinstance(s, str) for s in sloupce):
        raise ValueError()
    # Omezíme velikost už při čtení řádků. Před potvrzením známe celou odpověď.
    data = bytearray(_json({"id": cislo, "ok": True, "sloupce": sloupce})[:-1])
    data.extend(b',"radky":[')
    if len(data) + 2 > MAX_TELO:
        raise ValueError()
    if sloupce:
        prvni = True
        while True:
            radek = kurzor.fetchone()
            if radek is None:
                break
            if len(radek) != len(sloupce):
                raise ValueError()
            if not prvni:
                data.extend(b",")
            prvni = False
            cast = _json([_hodnota(v) for v in radek])
            if len(data) + len(cast) + 2 > MAX_TELO:
                raise ValueError()
            data.extend(cast)
    data.extend(b"]}")
    return data


def _provest(spojeni, cislo, sql, parametry):
    kurzor = spojeni.cursor()
    try:
        try:
            kurzor.execute(sql, parametry)
        except Exception as chyba:
            if (re.match(r"\s*CREATE\s+TABLE\s+HUGO\.Pamet\s*\(", sql, re.I)
                    and (getattr(chyba, "sqlcode", None) == -201
                         or re.search(r"\bSQLCODE\s*[:=]?\s*-201\b", str(chyba), re.I))):
                raise _TabulkaExistuje() from None
            raise
        data = _vysledek(kurzor, cislo)
    finally:
        kurzor.close()
    spojeni.commit()
    return data


def _zavrit(spojeni):
    if spojeni is not None:
        with suppress(Exception):
            spojeni.close()


def obslouzit(vstup, vystup, pripojit=_pripojit):
    """EOF ukončí práci. Po ztrátě hranice zprávy žádný další řádek neprovedeme."""
    spojeni = None
    posledni = 0
    try:
        while True:
            radek = vstup.readline(MAX_TELO + 2)
            if not radek:
                return
            if len(radek) > MAX_TELO + 1 or not radek.endswith(b"\n"):
                return
            try:
                telo = json.loads(radek.decode("utf-8"))
                cislo, sql, parametry = telo["id"], telo["sql"], telo["params"]
                if (type(cislo) is not int or not posledni < cislo <= 2**53 - 1
                        or not isinstance(sql, str) or not sql.strip() or not isinstance(parametry, list)):
                    return
            except (ValueError, KeyError, TypeError, RecursionError):
                return
            posledni = cislo
            try:
                if spojeni is None:
                    spojeni = pripojit()
                data = _provest(spojeni, cislo, sql, parametry)
            except Exception as chyba:
                # Nevíme, zda se zápis uložil. Nikdy jej neopakujeme ani nevracíme text výjimky.
                if spojeni is not None:
                    with suppress(Exception):
                        spojeni.rollback()
                    _zavrit(spojeni)
                    spojeni = None
                stav = {"id": cislo, "ok": False}
                if isinstance(chyba, _TabulkaExistuje):
                    stav["kod"] = -201
                data = _json(stav)
            vystup.write(data + b"\n")
            vystup.flush()
    finally:
        _zavrit(spojeni)


def main():
    vystup = sys.stdout.buffer
    # Výpisy knihovny nesmějí být součástí odpovědi. Server zahazuje i stderr.
    with open(os.devnull, "w", encoding="utf-8") as ticho, redirect_stdout(ticho):
        try:
            obslouzit(sys.stdin.buffer, vystup)
        except Exception:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
