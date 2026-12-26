"""Pouze syntetická data. Testy nikdy neimportují ovladač IRIS ani neotevírají databázi."""
import io
import json
import os
import subprocess
import sys
import unittest
from datetime import date
from decimal import Decimal
from pathlib import Path
from unittest.mock import Mock

import iris_sql


def dotaz(cislo, sql="SELECT 1", parametry=None):
    return json.dumps({"id": cislo, "sql": sql, "params": parametry or []}).encode() + b"\n"


def databaze(sloupce=(), radky=()):
    spojeni = Mock()
    kurzor = spojeni.cursor.return_value
    kurzor.description = [(s,) for s in sloupce] or None
    kurzor.fetchone.side_effect = [*radky, None]
    return spojeni


def zpracovat(zpravy, pripojit):
    vystup = io.BytesIO()
    iris_sql.obslouzit(io.BytesIO(zpravy), vystup, pripojit)
    return [json.loads(radek) for radek in vystup.getvalue().splitlines()]


class TestIrisSql(unittest.TestCase):
    def test_cteni_a_zapis(self):
        db = databaze(["Den", "Cena", "Text"], [(date(2026, 5, 6), Decimal("2.50"), "Čaj\n🐻".encode())])
        kurzor = db.cursor.return_value
        zprava = dotaz(1, "SELECT ?", ["A"])
        self.assertEqual(zpracovat(zprava, lambda: db), [
            {"id": 1, "ok": True, "sloupce": ["Den", "Cena", "Text"], "radky": [["2026-05-06", 2.5, "Čaj\n🐻"]]},
        ])
        kurzor.execute.assert_called_once_with("SELECT ?", ["A"])
        kurzor.close.assert_called_once()
        db.commit.assert_called_once()
        db.close.assert_called_once()
        db = databaze()
        pripojit = Mock(return_value=db)
        vysledky = zpracovat(dotaz(1, "INSERT", [1]) + dotaz(2, "INSERT", [2]), pripojit)
        self.assertEqual(vysledky, [{"id": i, "ok": True, "sloupce": [], "radky": []} for i in [1, 2]])
        self.assertEqual(db.commit.call_count, 2)
        pripojit.assert_called_once()
        db.close.assert_called_once()

    def test_chyba_potvrzeni_nebo_provedeni_neopakuje_zapis(self):
        for faze in ("execute", "commit"):
            with self.subTest(faze=faze):
                db, dalsi = databaze(), databaze(["n"], [[1]])
                kurzor = db.cursor.return_value
                operace = kurzor.execute if faze == "execute" else db.commit
                operace.side_effect = RuntimeError("citlivé údaje testu")
                db.rollback.side_effect = RuntimeError("další chyba")
                pripojit = Mock(side_effect=[db, dalsi])
                vysledky = zpracovat(dotaz(1, "INSERT", ["citlivé"]) + dotaz(2), pripojit)
                self.assertEqual(vysledky, [
                    {"id": 1, "ok": False}, {"id": 2, "ok": True, "sloupce": ["n"], "radky": [[1]]},
                ])
                kurzor.execute.assert_called_once_with("INSERT", ["citlivé"])
                self.assertEqual(db.commit.call_count, int(faze == "commit"))
                db.rollback.assert_called_once()
                db.close.assert_called_once()
                dalsi.cursor.return_value.execute.assert_called_once_with("SELECT 1", [])

    def test_znama_chyba_pripravy_neplati_pro_commit_ani_zapis(self):
        create = "CREATE TABLE HUGO.Pamet (ID INT)"
        for sql, faze, kod in [(create, "execute", {"kod": -201}), (create, "commit", {}), ("INSERT", "execute", {})]:
            db = databaze()
            operace = db.cursor.return_value.execute if faze == "execute" else db.commit
            operace.side_effect = RuntimeError("SQLCODE: -201 citlivé údaje testu")
            self.assertEqual(zpracovat(dotaz(1, sql), lambda: db), [{"id": 1, "ok": False, **kod}])

    def test_ztracena_odpoved_nezopakuje_zapis(self):
        db = databaze()
        vystup = Mock()
        vystup.flush.side_effect = BrokenPipeError()
        with self.assertRaises(BrokenPipeError):
            iris_sql.obslouzit(io.BytesIO(dotaz(1, "INSERT") + dotaz(2)), vystup, lambda: db)
        db.cursor.return_value.execute.assert_called_once_with("INSERT", [])
        db.commit.assert_called_once()
        db.close.assert_called_once()

    def test_neuplny_nebo_neplatny_vstup_neprovede_sql(self):
        for radek in (b"{}", b"{\xff}\n", b"[]\n", dotaz(0), dotaz(True), dotaz(1, ""),
                      dotaz(1, "SELECT ?", {"k": 1}), b"x" * iris_sql.MAX_TELO + b"x\n"):
            pripojit = Mock()
            self.assertEqual(zpracovat(radek + dotaz(2), pripojit), [])
            pripojit.assert_not_called()
        pripojit = Mock()
        self.assertEqual(zpracovat(dotaz(1).rstrip(), pripojit), [])
        pripojit.assert_not_called()

    def test_opakovane_cislo_neprovede_druhy_prikaz(self):
        db = databaze()
        self.assertEqual(len(zpracovat(dotaz(1, "INSERT") * 2, lambda: db)), 1)
        db.cursor.return_value.execute.assert_called_once()

    def test_velky_vysledek_nebo_neplatne_hodnoty_nepotvrdi(self):
        for hodnota in ("ě" * (iris_sql.MAX_TELO // 2), float("inf"), object()):
            db = databaze(["text"], [[hodnota], ["další řádek"]])
            self.assertEqual(zpracovat(dotaz(1), lambda: db), [{"id": 1, "ok": False}])
            db.cursor.return_value.fetchone.assert_called_once()
            db.commit.assert_not_called()
            db.rollback.assert_called_once()

    def test_skutecne_roury_s_nahradou_ovladace(self):
        # Nový proces dostane náhradu modulu ještě před spuštěním služby.
        kod = """
import sys, types
from unittest.mock import Mock
def spojeni(*args, **kwargs):
    print("Neveřejný výpis ovladače")
    db = Mock()
    kurzor = db.cursor.return_value
    kurzor.description = [("Text",)]
    kurzor.fetchone.side_effect = [["Řeka 🐻"], None]
    return db
sys.modules["iris"] = types.SimpleNamespace(connect=spojeni)
import iris_sql
sys.exit(iris_sql.main())
"""
        prostredi = {k: v for k, v in os.environ.items() if k.upper() in ("PATH", "SYSTEMROOT", "WINDIR")}
        prostredi.update(IRIS_SQL_HOST="test.invalid", IRIS_SQL_PORT="1972", IRIS_NAMESPACE="TEST",
                         IRIS_USER="test", IRIS_PASS="test", PYTHONUTF8="1")
        p = subprocess.run([sys.executable, "-B", "-c", kod], cwd=Path(__file__).parent, env=prostredi,
                           input=dotaz(1), capture_output=True, timeout=5, check=True)
        self.assertEqual(p.stderr, b"")
        self.assertEqual(p.stdout.count(b"\n"), 1)
        self.assertEqual(json.loads(p.stdout), {"id": 1, "ok": True, "sloupce": ["Text"], "radky": [["Řeka 🐻"]]})


if __name__ == "__main__":
    unittest.main()
