# Laboratorio sintético de adquisición y estadística · 5F-B / 5F-C.1

Solo investigación local. No introducir sesiones reales. La frontera del laboratorio
es una configuración cerrada de simulación. No hay lector de archivos, consentimientos,
proveedores, persistencia, credenciales, HTTP, firmas ni conexión con el realm.
Los objetos intermedios de generate y adapt contienen datos sintéticos efímeros.
Las funciones internas de etapa presuponen objetos del generador, sin getters ni proxies.
No exponerlas como validadores de datos externos. Usar inspect, study y resolutionStudy
en herramientas internas. Sus salidas solo contienen categorías y agregados.

## Representaciones

Scenario parte de baseline y admite exclusivamente las siguientes dimensiones.
Los límites del generador son de laboratorio. Se usan segundos Unix desde cero
para reproducibilidad. El reloj de admisión corresponde al final de la simulación.

| Campo           | Semántica                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| family          | watch, band o decoded-fit-like. Etiquetas para estratos, sin emulación de modelos reales                                                                                       |
| modality        | walking o running. 2 o 3 pasos sintéticos por segundo de intervalo, respectivamente                                                                                            |
| durationSeconds | 600 a 14400, múltiplo de 60                                                                                                                                                    |
| heart           | one cada segundo, five cada cinco, changes solo ante cambio de valor, constant sin variación o fractional-bpm con media unidad adicional                                       |
| movement        | increments por intervalo, zero medido, counter acumulado conocido, unknown-counter sin contrato, mean en milésimas de paso/minuto o instant puntual                            |
| intervalSeconds | 1, 5, 30 o 60. El valor observado se entrega al final del intervalo semiabierto. En instant el valor es puntual en el extremo, sin media conocida                              |
| shiftSeconds    | Entero de −29 a 29 aplicado al generar el movimiento. No se corrige el reloj para optimizar la correlación                                                                     |
| fractionalTime  | Añade medio segundo, incompatible sin una regla autorizada                                                                                                                     |
| overlap         | Segunda fuente coincidente en el primer intervalo                                                                                                                              |
| pause           | Omite lecturas cardíacas en [240,300) y descarta intervalos completos que toquen el interior de la pausa. El contador simulado permanece congelado en todo el hueco resultante |
| reset           | Solo contadores. Nueva época con reinicio explícito a cero al inicio del intervalo situado en 360 más el desplazamiento                                                        |

El generador varía los BPM en escalones de 15 s. La publicación condensada
omite lecturas repetidas. No se rellenan silencios. En 1 Hz, 14401 muestras
incluyen los dos extremos. El límite estructural de 20000 muestras de v1 no
cabe en cuatro horas con timestamps estrictamente crecientes en segundos.

## Adaptación y compatibilidad

Se conservan tiempos enteros y se representan en UTC (utc_seconds). La omisión
por pausa se declara como pause_omission. Solo se restan contadores con origen,
valor inicial cero, extremos, continuidad y semántica de pausa conocidos
(counter_deltas). Un cambio de época requiere evento coincidente (explicit_reset).
Una caída sin evento se considera conflicto. No hay extrapolación, reparto,
interpolación, redondeo, reconciliación ni conversión de cadencia instantánea.
El contrato de movimiento conserva null frente a cero. La identidad fija
sintética solo satisface el esquema local de sesión. Nunca se transmite.

Se aplican parseSession y parseMovement. Para entradas adaptadas se mide con
analyzeMultimodal y se obtiene por separado el resultado de evaluateEvidence.
Esto repite análisis y validaciones para preservar la política sin tocarla.
Todas las fuentes son P0. Un resultado suficiente inesperado o un error técnico
interrumpe el estudio. Ninguno se contabiliza como resultado negativo.

| Estado                      | Interpretación                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| structural_conflict         | Solapamiento, contador decreciente sin reinicio o registro estructuralmente inválido              |
| unauthorized_transformation | Sería necesario cambiar tiempos o BPM fraccionarios                                               |
| unknown_semantics           | No se acredita la media de intervalo o faltan garantías sobre el contador                         |
| insufficient_resolution     | Cero ventanas comparables                                                                         |
| partially_compatible        | Hay ventanas comparables pero falta cobertura conjunta o alguna ventana completa no es comparable |
| compatible                  | Tiempo conjunto completo y todas las ventanas enteras comparables                                 |

Se informa del primer impedimento de adaptación, empezando por solapamientos,
fracciones y semántica. Ante fallo de adaptación, métricas y resultado son null.
La clasificación técnica anterior es descriptiva y no aplica los umbrales de
aceptación. Una serie constante puede ser compatible y recibir rejected.

Se miden segundos cardíacos, de movimiento y conjuntos, duración, ventanas
completas y pares directos de 5D. Dividir tiempos por duración para proporciones.
Las pérdidas cuentan ventanas enteras con cobertura conjunta plena, al menos dos
muestras, sin conflicto y sin cadencia aprovechable. Un intervalo mayor que la
ventana tiene prioridad (aggregationLoss) sobre el cruce de un borde por un
intervalo más corto o igual (alignmentLoss). No se atribuyen huecos a estas
pérdidas. Nunca se cuentan pasos globales para inferir actividad. compareWindows
y resolutionStudy comparan únicamente resolución a 15, 30 y 60 segundos. Se
suman ventanas y segundos por perfil. El tiempo pesa más en sesiones largas.
No hay decisiones alternativas ni cambios de umbral. F18 sigue pendiente.

## Estadística

Trial empareja una configuración con una referencia definida antes de evaluarla.
observed significa actividad simulada, negative un control sintético y adversarial
una prueba controlada. La etiqueta no altera el generador ni la política.
study produce una tabla global y seis estratos cruzados por familia y modalidad.
aggregate permite probar la aritmética de las tres columnas con recuentos
representados por observaciones categóricas ficticias. No asigna procedencia ni
simula P4. El límite de 10000 filas es un máximo lógico, no un presupuesto de CPU.

Cada fila incluye sufficient_evidence, insufficient_evidence y rejected además
de la suma de los dos últimos (withoutAcceptance). Para cada celda se informa
número de casos, denominador de la fila, fracción e intervalo bilateral de Wilson
al 95 % sin corrección de continuidad. Para x éxitos en n casos, p=x/n y
z=1.959963984540054, centro=(x+z²/2)/(n+z²) y
radio=z·√(x·(1−p)+z²/4)/(n+z²). Con n=0 la tasa y el intervalo son null.

uncertain y unusable se cuentan por separado. Un fallo de adaptación también
es inutilizable. excluded cuenta la unión una sola vez. Las tasas condicionadas
a casos utilizables deben comunicarse junto a las exclusiones.

Los casos sintéticos correlacionados no constituyen ensayos independientes.
Wilson sirve para ensayar instrumentación bajo un modelo binomial. Estas
simulaciones no acreditan tasas reales de fraude, autenticidad, sensibilidad
ni especificidad. Cero aceptaciones bajo P0 es consecuencia de la política.

## Ejecución desde oracle

```sh
npm run check
node --permission --allow-fs-read='*' --test --test-isolation=none test/lab*.test.ts
node --permission --allow-fs-read='*' test/lab-benchmark.ts
node --permission --allow-fs-read='*' --test --test-isolation=none --test-skip-pattern='^(HTTP, firma|HTTP rechaza|JSON y XML malformados|números exactos|respuesta perdida|recuperación vigente|capacidad y purga|contar llamadas reales)' test/*.test.ts
```

El último comando excluye ocho pruebas anteriores que generan firmas.
El benchmark imprime p50 y p95 en milisegundos por rango más próximo,
con cuatro calentamientos y treinta ejecuciones por etapa. Se reutilizan
entradas preparadas. El reporte de compatibilidad no incluye serialización.
La agregación de 10000 filas se mide aparte de la evaluación de escenarios.
