import json
import operator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Tuple


RAIZ = Path(__file__).resolve().parent
CASOS = (
    "caso_01_concluye.json",
    "caso_02_no_concluye.json",
    "caso_03_conflicto.json",
)
UMBRAL = 0.20
META = "prioridad_tarea"
OPERADORES = {
    "==": operator.eq, "!=": operator.ne, "<": operator.lt,
    "<=": operator.le, ">": operator.gt, ">=": operator.ge,
}


@dataclass(frozen=True)
class Hecho:
    """Guarda un dato inicial o inferido y, si aplica, los disparos que lo respaldan."""
    nombre: str
    valor: Any
    cf: float
    origen: str
    clase: str = "inicial"
    disparos: Tuple["Disparo", ...] = ()


@dataclass(frozen=True)
class Disparo:
    """Conserva las premisas y las cuentas que explican un disparo."""
    regla: str
    prioridad: int
    cf_regla: float
    porque: str
    premisas: Tuple[Hecho, ...]
    cf_si: float
    aporte: float
    posterior: float
    formula: str


def leer_json(ruta):
    """Lee y devuelve el contenido JSON de un archivo UTF-8."""
    with ruta.open(encoding="utf-8") as archivo:
        return json.load(archivo)


def numero(valor):
    """Formatea un CF con dos decimales y coma, solo para la consola."""
    return f"{valor:.2f}".replace(".", ",")


def mostrar(valor):
    """Traduce valores de Python a etiquetas legibles en la traza."""
    if valor is None:
        return "desconocido"
    if isinstance(valor, bool):
        return "sí" if valor else "no"
    return str(valor)


def coincide(real, op, esperado):
    """Compara sin convertir tipos; None nunca satisface una condición."""
    if real is None or esperado is None:
        return False
    ambos_numericos = type(real) in (int, float) and type(esperado) in (int, float)
    if op in ("==", "!="):
        return (type(real) is type(esperado) or ambos_numericos) and OPERADORES[op](real, esperado)
    return ambos_numericos and OPERADORES[op](real, esperado)


def combinar(cf1, cf2):
    """Devuelve el CF combinado y la fórmula para dos aportes al mismo valor."""
    a, b = numero(cf1), numero(cf2)
    # Dos apoyos, dos rechazos o evidencias de signos opuestos.
    if cf1 >= 0 and cf2 >= 0:
        return cf1 + cf2 * (1 - cf1), f"{a} + ({b}) × (1 − ({a}))"
    if cf1 <= 0 and cf2 <= 0:
        return cf1 + cf2 * (1 + cf1), f"{a} + ({b}) × (1 + ({a}))"
    minimo = min(abs(cf1), abs(cf2))
    if minimo == 1:
        return 0.0, f"({a} + ({b})) / (1 − {numero(minimo)}); divisor cero, CF = 0"
    return (cf1 + cf2) / (1 - minimo), f"({a} + ({b})) / (1 − {numero(minimo)})"


class Motor:
    """Ejecuta encadenamiento hacia adelante con una memoria por caso."""
    def __init__(self, reglas, observaciones):
        """Separa las observaciones del JSON de los hechos ya consultados."""
        # sorted es estable: el último desempate es el orden original de bc.json.
        self.reglas = sorted(reglas, key=lambda r: (-r["prioridad"], -len(r["si"])))
        self.inferibles = {r["entonces"][0] for r in reglas}
        self.observaciones = observaciones
        self.iniciales = {}
        self.inferidos = {}
        self.disparadas = set()
        self.traza = []

    def anotar(self, evento, detalle):
        """Agrega un evento numerado al final de la traza del caso."""
        self.traza.append((len(self.traza) + 1, evento, detalle))

    def preguntar(self, nombre, regla):
        """Toma una respuesta del JSON y la guarda como hecho inicial."""
        self.anotar("PREGUNTA", f"{nombre} (lo necesita {regla})")
        dato = self.observaciones[nombre]
        hecho = Hecho(nombre, dato["valor"], float(dato["cf"]), dato["origen"])
        self.iniciales[nombre] = hecho
        self.anotar(
            "RESPUESTA",
            f"{nombre} = {mostrar(hecho.valor)}, CF {numero(hecho.cf)}. Origen: {hecho.origen}",
        )

    def evaluar_si(self, regla):
        """Devuelve las premisas que coinciden, los datos faltantes y los bloqueos."""
        premisas, faltantes, bloqueos = [], [], []
        for nombre, op, esperado in regla["si"]:
            if nombre in self.iniciales:
                hechos = [self.iniciales[nombre]]
            elif nombre in self.inferibles:
                hechos = [h for h in self.inferidos.values() if h.nombre == nombre]
            elif nombre in self.observaciones:
                faltantes.append(nombre)
                continue
            else:
                bloqueos.append(f"{nombre} no está en el caso y ninguna regla lo infiere")
                continue

            compatibles = [h for h in hechos if coincide(h.valor, op, esperado)]
            condicion = f"{nombre} {op} {mostrar(esperado)}"
            if not compatibles:
                conocidos = ", ".join(mostrar(h.valor) for h in hechos) or "aún no inferido"
                bloqueos.append(f"{condicion} no se cumple (dato: {conocidos})")
                continue

            hecho = max(compatibles, key=lambda h: h.cf)
            if hecho.cf <= UMBRAL:
                bloqueos.append(f"{condicion} tiene CF {numero(hecho.cf)}, no supera 0,20")
            premisas.append(hecho)
        return tuple(premisas), faltantes, bloqueos

    def disparar(self, regla, premisas):
        """Calcula el aporte y escribe o actualiza el hecho inferido."""
        cf_si = min((h.cf for h in premisas), default=1.0)
        cf_regla = float(regla["cf"])
        aporte = cf_regla * cf_si
        nombre, valor = regla["entonces"]
        clave = (nombre, type(valor), valor)
        previo = self.inferidos.get(clave)
        posterior, formula = combinar(previo.cf, aporte) if previo else (aporte, "")
        disparo = Disparo(
            regla["id"], regla["prioridad"], cf_regla, regla["porque"], premisas,
            cf_si, aporte, posterior, formula,
        )
        origen = f"{previo.origen}, {regla['id']}" if previo else regla["id"]
        aportes = previo.disparos if previo else ()
        self.inferidos[clave] = Hecho(
            nombre, valor, posterior, origen, "inferido", aportes + (disparo,),
        )
        self.disparadas.add(regla["id"])
        detalle = f"{regla['id']} → {nombre} = {mostrar(valor)}. {cuenta(disparo)}"
        if formula:
            detalle += f" Combinación: {formula} → {numero(posterior)}."
        self.anotar("REGLA_DISPARADA", detalle)

    def preparar_agenda(self):
        """Separa las candidatas, la próxima consulta y los descartes."""
        agenda, consulta, descartes = [], None, {}
        for regla in self.reglas:
            if regla["id"] in self.disparadas:
                continue
            premisas, faltantes, bloqueos = self.evaluar_si(regla)
            if bloqueos:
                descartes[regla["id"]] = "; ".join(bloqueos)
            elif not faltantes:
                agenda.append((regla, premisas))
            elif consulta is None and not agenda:
                # Antes de disparar una candidata, resuelve la falta de
                # datos de una regla que tendría precedencia sobre ella.
                consulta = (faltantes[0], regla["id"])
        return agenda, consulta, descartes

    def resolver(self, agenda):
        """Escoge la primera candidata en el orden de la base ya ordenada."""
        regla, premisas = agenda[0]
        if len(agenda) == 1:
            motivo = "es la única candidata"
        else:
            siguiente = agenda[1][0]
            if regla["prioridad"] != siguiente["prioridad"]:
                motivo = f"tiene mayor prioridad que {siguiente['id']}"
            elif len(regla["si"]) != len(siguiente["si"]):
                motivo = f"tiene más condiciones que {siguiente['id']}"
            else:
                motivo = f"aparece antes que {siguiente['id']} en bc.json"
        self.anotar("RESOLVER", f"{regla['id']} va primero: {motivo}.")
        return regla, premisas

    def ejecutar(self, caso):
        """Consulta, dispara y reevalúa hasta agotar la agenda.

        Devuelve los valores inferidos de la meta. La recomendación se
        registra en la traza después de comparar sus certezas.
        """
        self.anotar("INICIO", f"{caso}; meta {META}; umbral estricto > 0,20.")
        ciclo = 1
        while True:
            agenda, consulta, descartes = self.preparar_agenda()
            if consulta:
                self.preguntar(*consulta)
                continue

            candidatos = ", ".join(
                f"{r['id']} (prioridad {r['prioridad']}, {len(r['si'])} condiciones)"
                for r, _ in agenda
            )
            self.anotar("AGENDA", f"Ciclo {ciclo}: {candidatos or 'vacía'}.")
            if not agenda:
                # Sin candidatas ni consultas, toda regla pendiente tiene un bloqueo.
                for regla, razon in descartes.items():
                    self.anotar("REGLA_DESCARTADA", (regla, razon))
                self.anotar("PARADA", "No quedan reglas candidatas sin disparar.")
                break

            regla, premisas = self.resolver(agenda)
            self.disparar(regla, premisas)
            ciclo += 1

        opciones = [h for h in self.inferidos.values() if h.nombre == META]
        self.anotar("CONCLUSION", max(
            (h for h in opciones if h.cf > UMBRAL), key=lambda h: h.cf, default=None,
        ))
        for nombre in self.observaciones:
            if nombre not in self.iniciales:
                usada = any(nombre == c[0] for r in self.reglas for c in r["si"])
                razon = ("Ninguna regla la tiene en su SI." if not usada else
                         "No hizo falta consultarla para decidir una regla viva.")
                self.anotar("NO_PREGUNTADO", f"{nombre}: {razon}")
        return opciones


def cuenta(disparo):
    """Escribe la multiplicación del aporte con los valores del disparo."""
    return (
        f"Aporte: {numero(disparo.cf_regla)} × {numero(disparo.cf_si)} "
        f"= {numero(disparo.aporte)}."
    )


def imprimir_origen(hecho, sangria=""):
    """Muestra la evidencia guardada, incluso si una premisa fue inferida."""
    for disparo in hecho.disparos:
        print(
            f"{sangria}- {disparo.regla} | prioridad {disparo.prioridad} | "
            f"CF de la regla {numero(disparo.cf_regla)}"
            f"\n{sangria}  Porque: {disparo.porque}"
        )
        for premisa in disparo.premisas:
            print(
                f"{sangria}  {premisa.nombre} = {mostrar(premisa.valor)}, "
                f"{premisa.clase}, CF {numero(premisa.cf)}"
            )
            if premisa.disparos:
                imprimir_origen(premisa, sangria + "    ")
        print(f"{sangria}  {cuenta(disparo)}")
        if disparo.formula:
            print(f"{sangria}  Combinación: {disparo.formula} → {numero(disparo.posterior)}.")


def imprimir_traza(traza):
    """Presenta los pasos en orden y agrupa pregunta y respuesta en una entrada."""
    titulos = {
        "PREGUNTA": "CONSULTAS",
        "AGENDA": "AGENDA Y DISPAROS",
        "RESOLVER": "AGENDA Y DISPAROS",
        "REGLA_DISPARADA": "AGENDA Y DISPAROS",
        "PARADA": "AGENDA Y DISPAROS",
        "NO_PREGUNTADO": "DATOS NO CONSULTADOS",
    }
    etiquetas = {
        "AGENDA": "Agenda",
        "RESOLVER": "Elección",
        "REGLA_DISPARADA": "Disparo",
        "PARADA": "Parada",
    }
    seccion = None
    for indice, (paso, evento, detalle) in enumerate(traza):
        titulo = titulos.get(evento)
        if titulo is None:
            # El resultado va en el encabezado y los descartes en el CÓMO.
            continue
        if titulo != seccion:
            print(f"\n{titulo}")
            seccion = titulo
        if evento == "PREGUNTA":
            paso_respuesta, _, respuesta = traza[indice + 1]
            valor, origen = respuesta.split(". Origen: ", 1)
            _, motivo = detalle.split(" (", 1)
            print(f"  [{paso:02d}–{paso_respuesta:02d}] {valor} ({motivo}")
            print(f"          Origen: {origen}")
        elif evento == "NO_PREGUNTADO":
            print(f"  [{paso:02d}] {detalle}")
        else:
            print(f"  [{paso:02d}] {etiquetas[evento]}: {detalle}")


def imprimir_resultado(caso, motor, opciones):
    """Abre con la recomendación y cierra con su explicación en español."""
    roles = {"concluye": "CONCLUYE", "no_concluye": "NO CONCLUYE", "conflicto": "CONFLICTO"}
    rol = roles.get(caso["rol"], caso["rol"].upper())
    conclusion = next(detalle for _, evento, detalle in motor.traza if evento == "CONCLUSION")
    resultado = (f"{conclusion.nombre} = {mostrar(conclusion.valor)}, CF {numero(conclusion.cf)}"
                 if conclusion else "Sin recomendación")
    print(f"\n=== {rol}: {caso['caso']} ===")
    print(f"Resultado: {resultado}. Umbral: CF > {numero(UMBRAL)}.")
    imprimir_traza(motor.traza)
    print("\nCÓMO:")
    if conclusion:
        imprimir_origen(conclusion)
        for hecho in opciones:
            if hecho is conclusion:
                continue
            print(f"Alternativa: {hecho.nombre} = {mostrar(hecho.valor)}, CF {numero(hecho.cf)}.")
            imprimir_origen(hecho)
        if len(opciones) > 1:
            print("Se recomienda el valor con mayor CF. Los valores distintos no se combinan.")
    else:
        print("Ningún valor inferido superó el umbral. Revisión de reglas:")
        reglas_meta = {r["id"] for r in motor.reglas if r["entonces"][0] == META}
        for paso, evento, detalle in motor.traza:
            if evento == "REGLA_DESCARTADA" and detalle[0] in reglas_meta:
                regla, razon = detalle
                razon = razon.replace(" no se cumple (dato: ", " (observado: ")
                print(f"  [{paso:02d}] {regla} no disparó: {razon}.")
        for hecho in opciones:
            print(f"- {mostrar(hecho.valor)} quedó en CF {numero(hecho.cf)} y no supera el umbral.")
            imprimir_origen(hecho)


def main():
    """Carga la base de reglas y ejecuta los tres casos en el orden de la guía."""
    reglas = leer_json(RAIZ / "bc.json")["reglas"]
    for nombre_archivo in CASOS:
        caso = leer_json(RAIZ / "casos" / nombre_archivo)
        motor = Motor(reglas, caso["hechos"])
        opciones = motor.ejecutar(caso["caso"])
        imprimir_resultado(caso, motor, opciones)


if __name__ == "__main__":
    main()
