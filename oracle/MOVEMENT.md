# Movimiento y procedencia · 5D-B y 5D-C

Biblioteca experimental local para datos sintéticos. Desde oracle se puede
importar `analyzeMultimodal` de `./src/evidence/multimodal.ts` y pasar
`analyzeMultimodal(session.samples, movement, 30)`. El primer argumento son
muestras v1 previamente normalizadas. La ventana acepta 15, 30 (predeterminada)
o 60 segundos. La modalidad es declarativa. El resultado describe cobertura y
tendencias, sin decidir admisión, identidad ni autenticidad física.

## Contrato independiente

```json
{
  "version": 1,
  "modality": "walking",
  "intervals": [
    {"start":"2026-01-01T00:00:00Z","end":"2026-01-01T00:00:30Z","steps":42,"cadenceMilliSpm":84000},
    {"start":"2026-01-01T00:00:30Z","end":"2026-01-01T00:01:00Z","steps":0,"cadenceMilliSpm":null},
    {"start":"2026-01-01T00:01:30Z","end":"2026-01-01T00:02:00Z","steps":null,"cadenceMilliSpm":93000}
  ]
}
```

- Modalidad walking o running. Todos los campos son obligatorios y cerrados.
  De 1 a 14400 intervalos UTC estrictos de segundos enteros, ordenados,
  semiabiertos [inicio, fin), sin solapamiento. Cada uno dura 1–300 s y la
  extensión completa, incluidos huecos, no puede superar 14400 s.
- steps son incrementos de 0 a 60000 por intervalo. El adaptador debe conocer
  la semántica. No proporcionar contadores acumulativos. cadenceMilliSpm es
  la media del intervalo en milésimas de paso/minuto, de 0 a 1000000.
  Los límites son técnicos provisionales. No introducir lecturas instantáneas.
- null indica una medición desconocida. Al menos una de las dos debe existir.
  Cero es un valor informado. El ejemplo tiene 30 s sin registro y 30 s con
  cero declarado. Las duraciones por categoría describen intervalos completos
  con esa declaración, sin afirmar movimiento en cada segundo.
- Para datos serializados usar directamente string o Uint8Array (UTF-8 estricto),
  máximo 2000000 bytes. No preprocesar con JSON.parse porque se perderían claves
  repetidas y precisión. Se verifican las cifras originales mediante Node 26.
  Los objetos internos ya construidos deben ser datos simples de confianza,
  sin getters. Se validan forma, cantidades y valores, pero el tamaño y la
  representación originales solo pueden comprobarse al recibir texto o bytes.
- La separación del parser del endpoint evita acoplar sus límites. El JSON
  de movimiento puede contener 57601 comas estructurales, más de las 41000
  del lector cardíaco. El número de claves se contrasta con el contrato cerrado.
  Al añadir campos opcionales en otra versión habrá que revisar ese control.
- parseMovement devuelve segmentos internos en segundos Unix o lanza
  MovementError con código estable. analyzeMultimodal transforma los errores de
  contrato en hallazgos sin eco de la entrada. Una entrada ausente (null)
  genera incertidumbre y conserva el informe cardíaco. Los fallos inesperados
  se propagan. Los auxiliares align y correspondence presuponen series validadas.

## Cobertura y tendencias

movement resume toda la fuente, incluso fuera de la sesión. Sus huecos se
calculan entre el primer inicio y el último fin. La cadencia derivada usa
60000 por pasos dividido por segundos con pasos conocidos. La declarada se
pondera por los segundos con cadencia. Cada resultado se redondea al entero
más cercano, con empates hacia arriba. Los denominadores pueden diferir.
Un cero y una medición positiva simultáneos generan una discrepancia descriptiva.

alignment recorta la cobertura de movimiento a la sesión cardíaca. Los segmentos
cardíacos unen muestras separadas por hasta 10 s. Un recorrido ordenado calcula
la intersección exacta con el movimiento, incluso con huecos internos.
Los intervalos de cero también aportan cobertura. Las ventanas sin registro se
omiten y se conservan desplazamientos relativos. Leer unknownMovementSeconds
para el tiempo completo sin movimiento documentado dentro de la sesión.

Solo se asignan pasos o cadencia a una ventana si intervalos enteros con esa
medición cubren exactamente la ventana. Un minuto con 60 pasos no se divide en
dos mitades de 30 pasos. Con ventanas de 30 s se conserva la cobertura y el
total global, pero las dos cantidades locales son null. stepSeconds y
cadenceSeconds por ventana cuentan solo intervalos enteros asignables.

comparisons mantiene los cinco retardos 0, 15, 30, 60 y 90 s. Para movimiento
en t se estudia el corazón en t + retardo. No hay ajuste de relojes ni selección
de un máximo. Cada comparación incluye los segundos conjuntos y las ventanas
comparables. Solo se comparan ventanas completas, consecutivas, sin conflicto,
con cobertura conjunta total, dos muestras cardíacas como mínimo y una
cadencia disponible del mismo tipo. La mediana incluye la muestra final de
la sesión si coincide con el extremo de la última ventana. Se cuentan cambios
de igual signo, de signo opuesto o con al menos una serie estable. Se informa
por separado para las cadencias declarada y derivada. null indica que no hay
transiciones comparables. La tendencia no es una probabilidad de actividad.

## Procedencia y privacidad

La ruta operativa solo asigna P0 a cada fuente importada por separado. No
acepta garantías del cliente. classifyGuarantees modela hipótesis internas para
pruebas. Carece de verificadores reales. P1 presupone origen de entrega
verificado, P2 añade autorización del proveedor y presupone recuperación
directa comprobada por el futuro adaptador. P3 exige origen e integridad
verificados desde la adquisición. P4 añade frescura y vinculación con la sesión.
Cualquier verificación fallida deja P0 y conserva el estado fallido. Ningún
nivel identifica físicamente al participante. No hay adaptadores externos.

El informe contiene métricas sensibles. Usarlo solo en memoria, sin registros,
persistencia o publicación. La biblioteca no protege frente a un llamante que
decida guardar su resultado. C1 solo vincula las muestras cardíacas. El informe
no permite detectar de forma general registros fabricados, desplazados o de
personas distintas. No se modifica la firma, la caché ni el endpoint v1.

## Pruebas y mediciones

Desde oracle con Node 26 y las dependencias ya instaladas:

```sh
npm run check
npm test
node --permission --allow-fs-read='*' --test --test-isolation=none test/{movement,alignment,consistency,provenance,multimodal}.test.ts
node test/movement-benchmark.ts
```

El benchmark usa tres calentamientos y 20 mediciones por etapa con ventana
de 30 s. Las etapas se solapan y no deben sumarse. La alineación recorre
O(n + m) con ventanas y duraciones acotadas. Los cinco retardos son fijos.
El análisis cardíaco mantiene O(n log n) y el espacio total es O(n + m).
Las entradas de 20000 muestras sobrepasan la duración admisible del oráculo
y ejercitan el límite estructural. Se generan intervalos contiguos de 1 s.

Medición local en Node 26.14.0 con 20000 muestras y 14400 intervalos.
Latencias en ms, memoria en MiB del proceso muestreada tras cada llamada.

| Etapa | p50 | p95 | CPU media | RSS | Heap |
|---|---:|---:|---:|---:|---:|
| Cardíaco | 19.04 | 21.51 | 22.34 | 222.73 | 75.35 |
| Validación objeto | 9.58 | 12.31 | 12.67 | 229.11 | 90.57 |
| Decodificación y validación | 41.98 | 46.96 | 47.78 | 233.96 | 73.51 |
| Alineación | 0.39 | 0.43 | 0.56 | 233.96 | 28.39 |
| Correspondencia con cinco retardos | 4.20 | 4.39 | 4.75 | 233.96 | 54.59 |
| Multimodal objeto | 36.37 | 39.96 | 41.47 | 233.96 | 66.73 |
| Multimodal con movimiento UTF-8 | 72.39 | 77.45 | 87.14 | 222.66 | 69.42 |

El movimiento serializado ocupa 1368048 bytes. La validación de tokens
añade coste apreciable. El presupuesto orientativo adicional de 25 ms
requiere revisión si se añade una ruta serializada. La memoria incluye
lotes anteriores y efectos de recolección. No se midió carga concurrente
ni latencia HTTP del motor porque permanece aislado.
