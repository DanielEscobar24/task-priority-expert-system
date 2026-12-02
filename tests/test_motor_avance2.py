"""Pruebas de la rúbrica; este archivo no se adjunta a la entrega."""
from contextlib import redirect_stdout
import io
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

from correr import CASOS, META, RAIZ, Motor, combinar, imprimir_resultado, leer_json


def dato(valor, cf=1):
    return {"valor": valor, "cf": cf, "origen": "Dato de prueba", "clase": "inicial"}


def regla(id_, prioridad, si, valor="alta", cf=1, meta=META):
    return {
        "id": id_, "prioridad": prioridad, "si": si,
        "entonces": [meta, valor], "cf": cf, "porque": "Razón de prueba.",
    }


def eventos(motor, tipo):
    return [detalle for _, evento, detalle in motor.traza if evento == tipo]


class MotorAvance2(unittest.TestCase):
    def test_tres_casos_e_informe_desde_carpeta_limpia(self):
        with tempfile.TemporaryDirectory() as temporal:
            raiz = Path(temporal)
            for nombre in ("correr.py", "bc.json"):
                shutil.copyfile(RAIZ / nombre, raiz / nombre)
            (raiz / "casos").mkdir()
            for nombre in CASOS:
                shutil.copyfile(RAIZ / "casos" / nombre, raiz / "casos" / nombre)
            salida = subprocess.run(
                [sys.executable, "correr.py"], cwd=raiz, stdin=subprocess.DEVNULL,
                capture_output=True, text=True, encoding="utf-8", timeout=10, check=True,
            ).stdout

        bloques = re.split(r"^=== .+ ===$", salida, flags=re.M)[1:]
        self.assertEqual(len(bloques), 3)
        orden = [
            [("importancia", "r7"), ("esfuerzo", "r7")],
            [("importancia", "r7"), ("esfuerzo", "r6"), ("plazo", "r6")],
            [("importancia", "r7"), ("esfuerzo", "r7"), ("plazo", "r7")],
        ]
        for bloque, preguntas in zip(bloques, orden):
            self.assertEqual(re.findall(r"^  \[\d+–\d+\] (\w+) = .* \(lo necesita (r\d+)\)$", bloque, re.M), preguntas)
            self.assertIn("DATOS NO CONSULTADOS", bloque)
            self.assertIn("fecha_entrega: Ninguna regla la tiene en su SI.", bloque)
            self.assertLess(bloque.index("Resultado:"), bloque.index("CONSULTAS"))
            self.assertLess(bloque.index("AGENDA Y DISPAROS"), bloque.index("CÓMO:"))
            self.assertEqual(bloque.count("CÓMO:"), 1)
        self.assertIn("Resultado: prioridad_tarea = alta, CF 0,72.", bloques[0])
        self.assertIn("Resultado: Sin recomendación.", bloques[1])
        self.assertEqual(len(re.findall(r"^  \[\d+\] r\d+ no disparó:", bloques[1], re.M)), 8)
        self.assertIn("Resultado: prioridad_tarea = alta, CF 0,81.", bloques[2])
        self.assertIn("Alternativa: prioridad_tarea = media, CF 0,54.", bloques[2])
        self.assertIn("Porque:", bloques[2].split("Alternativa:")[1])
        self.assertEqual(re.findall(r"Disparo: (r\d+) ", bloques[2]), ["r7", "r2"])

        informe = (RAIZ / "Avance 2 - Informe y entrega.md").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r"^## (\d)\.", informe, re.M), list("123456"))
        extractos = [
            bloque for bloque in re.findall(r"```text\n(.*?)\n```", informe, re.S)
            if bloque.startswith(("AGENDA Y DISPAROS", "Resultado:"))
        ]
        self.assertEqual(len(extractos), 4)
        for extracto, indice in zip(extractos, (2, 0, 1, 2)):
            for linea in extracto.splitlines():
                self.assertIn(linea, bloques[indice].splitlines())

    def test_json_consolo_observaciones_y_nombres_validos(self):
        patron = r"[a-z][a-z0-9_]*"
        reglas = leer_json(RAIZ / "bc.json")["reglas"]
        self.assertGreaterEqual(len(reglas), 8)
        for r in reglas:
            self.assertIsNotNone(re.fullmatch(patron, r["id"]))
            for nombre, *_ in (*r["si"], r["entonces"]):
                self.assertIsNotNone(re.fullmatch(patron, nombre))
        for archivo in CASOS:
            hechos = leer_json(RAIZ / "casos" / archivo)["hechos"]
            self.assertNotIn(META, hechos)
            for nombre, hecho in hechos.items():
                self.assertIsNotNone(re.fullmatch(patron, nombre))
                self.assertEqual(hecho["clase"], "inicial")
                self.assertTrue(hecho["origen"])
                self.assertIn("valor", hecho)
                self.assertTrue(-1 <= hecho["cf"] <= 1)

    def test_umbral_estricto_en_agenda_y_recomendacion(self):
        for cf in (0.19, 0.20, 0.21):
            motor = Motor([regla("r1", 1, [["dato", "==", True]])], {"dato": dato(True, cf)})
            hechos = motor.ejecutar("umbral del SI")
            self.assertEqual(bool(hechos), cf > 0.20)
        motor = Motor([regla("r1", 1, [], cf=0.20)], {})
        hechos = motor.ejecutar("umbral de la salida")
        self.assertEqual(hechos[0].clase, "inferido")
        self.assertIsNone(eventos(motor, "CONCLUSION")[0])

    def test_no_pregunta_por_regla_bloqueada_y_distingue_false_de_none(self):
        reglas = [regla("r1", 20, [["gate", "==", True], ["sobrante", "==", True]]),
                  regla("r2", 10, [["gate", "==", False]], "media")]
        for valor, esperado in [(False, ["r2"]), (None, [])]:
            motor = Motor(reglas, {"gate": dato(valor), "sobrante": dato(True)})
            self.assertFalse(motor.iniciales)
            motor.ejecutar("consulta selectiva")
            self.assertEqual(eventos(motor, "PREGUNTA"), ["gate (lo necesita r1)"])
            self.assertEqual(sorted(motor.disparadas), esperado)

    def test_orden_prioridad_especificidad_y_archivo_sin_repetir_disparos(self):
        reglas = [
            regla("r1", 10, [["dato", "==", True]], cf=0.3),
            regla("r2", 20, [["dato", "==", True]], cf=0.3),
            regla("r3", 20, [["dato", "==", True], ["otro", "==", True]], cf=0.4),
            regla("r4", 20, [["dato", "==", True], ["otro", "==", True]], cf=0.5),
        ]
        motor = Motor(reglas, {"dato": dato(True), "otro": dato(True)})
        motor.ejecutar("desempates")
        self.assertEqual([x.split()[0] for x in eventos(motor, "REGLA_DISPARADA")],
                         ["r3", "r4", "r2", "r1"])
        motivos = eventos(motor, "RESOLVER")
        self.assertIn("aparece antes que r4 en bc.json", motivos[0])
        self.assertIn("tiene más condiciones que r2", motivos[1])
        self.assertIn("tiene mayor prioridad que r1", motivos[2])

    def test_combina_y_explica_una_premisa_inferida_sin_preguntarla(self):
        reglas = [
            regla("r1", 30, [["dato", "==", True]], True, 0.60, "puente"),
            regla("r2", 20, [["puente", "==", True]], cf=0.70),
            regla("r3", 10, [["dato", "==", True]], cf=0.40),
        ]
        motor = Motor(reglas, {"dato": dato(True), "puente": dato(False)})
        hechos = motor.ejecutar("combinación")
        self.assertEqual(eventos(motor, "PREGUNTA"), ["dato (lo necesita r1)"])
        self.assertAlmostEqual(hechos[0].cf, 0.652)
        self.assertEqual([d.regla for d in hechos[0].disparos], ["r2", "r3"])
        self.assertTrue(any("Combinación:" in x for x in eventos(motor, "REGLA_DISPARADA")))
        salida = io.StringIO()
        with redirect_stdout(salida):
            imprimir_resultado({"rol": "prueba", "caso": "combinación"}, motor, hechos)
        como = salida.getvalue().split("CÓMO:")[1]
        for prueba in ("puente = sí, inferido, CF 0,60", "- r1 |", "- r2 |", "- r3 |", "Combinación:"):
            self.assertIn(prueba, como)

    def test_tres_formulas_y_divisor_cero(self):
        for a, b, resultado in [(0.6, 0.4, 0.76), (-0.6, -0.4, -0.76),
                                 (0.76, -0.2, 0.7), (1, -1, 0)]:
            with self.subTest(a=a, b=b):
                combinado, formula = combinar(a, b)
                self.assertAlmostEqual(combinado, resultado)
                self.assertTrue(formula)
