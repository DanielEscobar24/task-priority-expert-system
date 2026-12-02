# Task Priority: sistema experto para la priorización de tareas

**Proyecto 1 · Avance 2: Motor de inferencia**  
Institución Universitaria Salazar y Herrera · Ingeniería de Sistemas  
Sistemas Expertos (SISTE11-531) · Docente: Santiago Rivera López

## 1. Integrantes

| Nombre completo | Código estudiantil |
| --- | --- |
| Daniel Escobar Muñoz | 202210280 |
| Manuela Escobar Hernández | [Completar en Word] |

## 2. El sistema

Task Priority recomienda qué prioridad darle a una tarea pendiente. Está dirigido a estudiantes y a otras personas que organizan compromisos académicos, laborales o personales y necesitan decidir qué atender primero. El sistema considera la importancia de la tarea, el esfuerzo estimado y, si una regla lo necesita, la cercanía del plazo. Su salida es una prioridad para la tarea evaluada: alta, media o baja. Si la evidencia no alcanza, el programa informa que no hay recomendación.

El proyecto continúa el sistema presentado en el informe de octubre y conserva el encadenamiento hacia adelante elegido por el grupo. Como referente de conocimiento se usan los criterios de priorización documentados en el informe anterior: la matriz de Eisenhower descrita por Asana y las prácticas de priorización de tareas de Atlassian. El grupo formalizó esos criterios en ocho reglas SI–ENTONCES y propuso sus factores de certeza (CF). Las cifras no se atribuyen a Asana o Atlassian ni se presentan como probabilidades medidas.

Se reutilizan la misma base de conocimientos y los tres casos del Avance 1. Lo nuevo es el motor de inferencia en Python, el subsistema de consultas y la explicación de cada resultado. No se modificaron los archivos de reglas ni los casos para este avance. El sistema no calcula un calendario ni toma en cuenta dependencias entre tareas. El motor trabaja con una memoria de hechos por caso y escribe la meta `prioridad_tarea` como hecho inferido si una regla la produce. Esa meta no viene en ninguno de los tres JSON de entrada. La ejecución no depende de la aplicación web.

## 3. El motor

`correr.py` lee `bc.json` y ejecuta encadenamiento hacia adelante. En cada vuelta prepara la agenda con las reglas que aún no se han disparado, tienen el SI satisfecho y superan estrictamente el umbral de **0,20**. Si una regla de mayor precedencia necesita un dato observado, el motor puede consultar ese dato y reevaluar antes de elegir. El orden de resolución es **mayor prioridad**, luego **mayor cantidad de condiciones** y finalmente **orden de aparición en `bc.json`**.

Al disparar, el motor registra el valor inferido, su CF y la regla de origen. Después rearma la agenda. Termina cuando no quedan candidatas ni consultas que puedan habilitar otra regla. Si hay varias prioridades inferidas, recomienda la de mayor CF siempre que sea superior a 0,20. La prioridad numérica de la regla determina qué se ejecuta primero; el CF determina qué valor se recomienda al final.

El CF del SI es el menor CF de las premisas satisfechas. El aporte es **CF de la regla × CF del SI**. Si dos reglas escriben el mismo hecho con el mismo valor, el motor combina el CF acumulado `a` con el nuevo aporte `b`:

| Evidencia | CF combinado |
| --- | --- |
| Dos aportes a favor | `a + b × (1 − a)` |
| Dos aportes en contra | `a + b × (1 + a)` |
| Aportes de signos opuestos | `(a + b) / (1 − min(abs(a), abs(b)))` |

Para signos opuestos, el programa devuelve 0 si el denominador es cero. En los tres casos oficiales no hubo combinación: el conflicto genera alta y media, dos valores distintos. Por eso no aparece una cuenta de combinación en su traza.

**Fragmento de `Motor.ejecutar()` en `correr.py`.** Las líneas omitidas registran en la traza la agenda y las razones de descarte. La consulta no consume un ciclo de disparo: incorpora un hecho y obliga a evaluar de nuevo.

```python
while True:
    agenda, consulta, descartes = self.preparar_agenda()
    if consulta:
        self.preguntar(*consulta)
        continue

    # Se omite el registro de la agenda y los descartes en la traza.
    if not agenda:
        break

    regla, premisas = self.resolver(agenda)
    self.disparar(regla, premisas)
    ciclo += 1
```

**Extracto de la consola, caso conflicto:**

```text
AGENDA Y DISPAROS
  [08] Agenda: Ciclo 1: r7 (prioridad 100, 3 condiciones), r2 (prioridad 20, 2 condiciones).
  [09] Elección: r7 va primero: tiene mayor prioridad que r2.
  [10] Disparo: r7 → prioridad_tarea = alta. Aporte: 0,90 × 0,90 = 0,81.
  [11] Agenda: Ciclo 2: r2 (prioridad 20, 2 condiciones).
  [12] Elección: r2 va primero: es la única candidata.
  [13] Disparo: r2 → prioridad_tarea = media. Aporte: 0,60 × 0,90 = 0,54.
  [14] Agenda: Ciclo 3: vacía.
```

## 4. Consultas

El motor lee el archivo del caso como fuente de respuestas, pero arranca con la memoria de hechos vacía. **Detecta** qué datos observados faltan, **decide** cuál necesita una regla todavía viable y **guarda** una respuesta del JSON con su valor, CF y origen como hecho inicial. Reevalúa las reglas después de cada respuesta.

Si una premisa debe ser inferida, no se pregunta: el motor espera a que otra regla la escriba y vuelve a evaluarla cuando rearma la agenda. Si el hecho no está en el JSON y ninguna regla lo escribe, la condición no se cumple. Un dato guardado se reutiliza sin repetir la pregunta. Si una condición ya resulta falsa, no pide las condiciones restantes para esa regla; puede pedir ese mismo dato si otra regla viable lo necesita.

| Caso | Orden de preguntas | Regla que motivó cada pregunta |
| --- | --- | --- |
| Concluye | `importancia` → `esfuerzo` | `r7` → `r7` |
| No concluye | `importancia` → `esfuerzo` → `plazo` | `r7` → `r6` → `r6` |
| Conflicto | `importancia` → `esfuerzo` → `plazo` | `r7` → `r7` → `r7` |

En ninguno se pregunta `fecha_entrega` porque ninguna regla la usa directamente en su SI. Las reglas que necesitan la urgencia consultan `plazo`, categoría ya preparada en el JSON con la referencia fija del **8 de noviembre de 2026**. El runner no la recalcula con la fecha del día. En concluye tampoco se pregunta `plazo`: `r7` exige esfuerzo bajo, pero la respuesta fue alto; `r1` puede decidir sin el plazo. Una regla puede motivar una consulta sin llegar a dispararse.

## 5. Los tres casos

### 5.1. Concluye: estudiar para un examen de matemáticas

Las consultas son `importancia` y `esfuerzo`. La única candidata es `r1`. Al dispararse, agrega `prioridad_tarea = alta` como hecho inferido con **CF 0,72**.

**Traza de ejecución:**

```text
Resultado: prioridad_tarea = alta, CF 0,72. Umbral: CF > 0,20.
  [06] Agenda: Ciclo 1: r1 (prioridad 20, 2 condiciones).
  [08] Disparo: r1 → prioridad_tarea = alta. Aporte: 0,90 × 0,80 = 0,72.
```

**Cómo.** `r1` (prioridad 20, CF de la regla 0,90) recomienda prioridad alta porque el impacto alto y el esfuerzo alto o medio justifican atender la tarea aunque no se conozca el vencimiento. Su SI exige importancia alta y esfuerzo distinto de bajo:

| Premisa | Valor observado | Clase | CF | Origen |
| --- | --- | --- | --- | --- |
| `importancia == alta` | alta | inicial | 0,90 | Valoración del estudiante por el peso del examen; aún no confirma todos los criterios. |
| `esfuerzo != bajo` | alto | inicial | 0,80 | Estimación de más de tres horas de repaso; aún no ha resuelto todos los temas. |

El CF del SI es `min(0,90; 0,80) = 0,80`. El aporte de `r1` es **0,90 × 0,80 = 0,72**. No hubo combinación.

### 5.2. No concluye: ordenar material de lectura opcional sin fecha de entrega

Las consultas guardan `importancia = baja` (CF 0,90), `esfuerzo = bajo` (CF 0,90) y `plazo = sin_fecha` (CF 1,00). Son hechos iniciales. La primera agenda queda vacía. El programa no escribe ninguna prioridad ni asigna una por defecto.

**Traza de ejecución:**

```text
Resultado: Sin recomendación. Umbral: CF > 0,20.
  [08] Agenda: Ciclo 1: vacía.
  [11] r6 no disparó: plazo != sin_fecha (observado: sin_fecha).
```

**Cómo.** No hay recomendación por encima de 0,20. Estas son las condiciones que bloquearon cada regla capaz de escribir la meta:

| Regla | Condiciones que no se cumplieron |
| --- | --- |
| `r7` | Importancia alta y plazo urgente. |
| `r8` | Importancia media, esfuerzo distinto de bajo y plazo urgente. |
| `r6` | Plazo distinto de `sin_fecha`. |
| `r1` | Importancia alta y esfuerzo distinto de bajo. |
| `r2` | Importancia alta. |
| `r3` | Importancia media y esfuerzo distinto de bajo. |
| `r4` | Importancia media. |
| `r5` | Esfuerzo distinto de bajo. |

`sin_fecha` es una respuesta conocida, no un dato faltante. Por eso la condición de `r6` es falsa.

### 5.3. Conflicto: confirmar asistencia a una evaluación obligatoria

Las consultas son `importancia`, `esfuerzo` y `plazo`. En el ciclo 1 están `r7` y `r2`. El motor dispara primero `r7` (prioridad 100 frente a 20), rearma la agenda y dispara `r2` en el ciclo 2. En el ciclo 3 ya no hay candidatas. El extracto de la sección 3 muestra ambos disparos. La consola abre con el resultado y registra la parada al agotar la agenda:

```text
Resultado: prioridad_tarea = alta, CF 0,81. Umbral: CF > 0,20.
  [21] Parada: No quedan reglas candidatas sin disparar.
```

| Premisa | Valor | Clase | CF | Regla |
| --- | --- | --- | --- | --- |
| `importancia == alta` | alta | inicial | 0,90 | `r7`, `r2` |
| `esfuerzo == bajo` | bajo | inicial | 0,90 | `r7`, `r2` |
| `plazo == urgente` | urgente | inicial | 1,00 | `r7` |

La importancia proviene de la valoración del estudiante sobre la evaluación, aunque falta confirmar una condición del aviso. El esfuerzo proviene de revisar el formulario breve de confirmación, que podría requerir una aclaración. El plazo es la categoría que el caso preparó a partir de la fecha de entrega y su referencia fija.

**Cómo llegó a alta.** `r7` (prioridad 100, CF de la regla 0,90) recomienda atención alta porque el vencimiento urgente refuerza la prioridad de una tarea importante aunque su esfuerzo sea reducido. CF del SI: `min(0,90; 0,90; 1,00) = 0,90`. Aporte: **0,90 × 0,90 = 0,81**.

**Cómo llegó a media.** La justificación de `r2` (prioridad 20, CF de la regla 0,60) es que una tarea importante pero breve admite planificación regular cuando no hay evidencia adicional de urgencia. Su SI solo comprueba importancia alta y esfuerzo bajo; no revisa el plazo. CF del SI: `min(0,90; 0,90) = 0,90`. Aporte: **0,60 × 0,90 = 0,54**.

La recomendación final es **alta (CF 0,81)** porque tiene mayor CF que media (0,54). No se combinaron los aportes porque producen valores distintos. Ninguna premisa de las reglas disparadas en los tres casos fue inferida; todos esos datos provinieron de consultas al JSON.

## 6. Cómo correrlo

Extraer el ZIP y abrir una terminal en la carpeta que contiene `correr.py`, `bc.json` y `casos/`. Con Python 3 disponible, ejecutar:

```bash
python correr.py
```

El comando no necesita argumentos, paquetes externos ni respuestas por teclado. Si la instalación de Linux expone Python 3 como `python3`, el equivalente es `python3 correr.py`. La consola imprime, en orden, **concluye**, **no concluye** y **conflicto**. Cada caso abre con el resultado y el umbral. Después muestra las consultas, la agenda por ciclo, los disparos, los datos no consultados y el CÓMO en español. Los números entre corchetes identifican los pasos de la traza; el resumen y las explicaciones se presentan por separado para facilitar la lectura.

---

## Checklist interno para armar el ZIP

Este bloque es para el grupo. **No copiarlo al PDF ni incluir el Markdown en el ZIP.**

### Preparar el PDF

- [ ] Pasar el contenido hasta **6. Cómo correrlo** a Word. Confirmar nombres completos y agregar ambos códigos estudiantiles en Word.
- [ ] Mantener las seis secciones, en español, con al menos **tres páginas de desarrollo**. La portada por sí sola no cuenta como desarrollo. Dar aproximadamente media página a **El sistema**.
- [ ] Abrir el PDF exportado, revisar que las tablas se lean y comparar el orden de consultas, los CF y las conclusiones con una ejecución real. No copiar la documentación o las cifras del Avance 1.
- [ ] Exportar con el patrón `InformeMI_Apellido1_Apellido2.pdf`. Usar los mismos apellidos en el PDF y el ZIP.

### Armar y comprobar el paquete

```text
Avance2_Apellido1_Apellido2.zip
├── InformeMI_Apellido1_Apellido2.pdf
├── correr.py
├── bc.json
└── casos/
    ├── caso_01_concluye.json
    ├── caso_02_no_concluye.json
    └── caso_03_conflicto.json
```

- [ ] Comprimir esos **seis archivos**, conservando `casos/` y dejando `correr.py`, `bc.json` y el PDF en la raíz; no comprimir el repositorio entero. Excluir el Word, el Markdown, el README, la web y las dependencias.
- [ ] Extraer el ZIP en una carpeta vacía y ejecutar `python correr.py` desde la raíz extraída. Verificar: **alta 0,72 → sin recomendación → alta 0,81 frente a media 0,54**.
- [ ] Una sola persona sube el ZIP. Confirmar en Campus Virtual que quede registrada la entrega del archivo correcto.

Opcional: desde una carpeta de preparación limpia donde ya estén los seis archivos, se puede crear y listar el ZIP sin herramientas externas. Sustituir `Apellido1_Apellido2` por los apellidos acordados:

```bash
python -m zipfile -c Avance2_Apellido1_Apellido2.zip InformeMI_Apellido1_Apellido2.pdf correr.py bc.json casos/caso_01_concluye.json casos/caso_02_no_concluye.json casos/caso_03_conflicto.json
python -m zipfile -l Avance2_Apellido1_Apellido2.zip
```

### Control de la rúbrica antes de subir

| Criterio | Evidencia que debe quedar en la entrega | Control final |
| --- | --- | --- |
| Motor · 40 % | Secciones 2, 3 y 5. Mismo sistema y modo elegido en octubre; ciclo propio, umbral estricto y tres casos automáticos. | Confirmar que el conflicto dispara `r7` y `r2`, y que el PDF y la consola coinciden. Las tres fórmulas están implementadas, pero los casos oficiales no combinan valores. |
| Consultas · 25 % | Sección 4. Orden real de las preguntas, valor/CF/origen desde JSON y explicación de `fecha_entrega` sin consultar. | Comparar con los bloques CONSULTAS y DATOS NO CONSULTADOS de la consola. |
| El cómo · 25 % | Sección 5. Cada caso incluye una traza y una explicación aparte. Las reglas disparadas tienen razón, premisas y aporte; el caso sin conclusión justifica los ocho descartes. | Confirmar que el PDF conserva las tablas y que las cuentas coinciden. La guía indica que un CF distinto baja Motor y El cómo a Aceptable. |
| Entrega · 10 % | PDF en español con las seis secciones, nombres completos y códigos. ZIP con los seis archivos y nombres de la guía. | Contar al menos tres páginas de desarrollo, ejecutar desde el ZIP extraído y comprobar el registro en Campus. |

Para repetir las pruebas técnicas del repositorio: `python3 -m unittest discover -s tests -p test_motor_avance2.py`. Estas pruebas no se incluyen en el ZIP.
