# Análisis interno de BPM · 5B y 5C

Desde oracle, importar `analyze` de `./src/evidence/engine.ts` y llamar
`analyze(session.samples, 30)` con muestras normalizadas v1. Las ventanas
admiten 15, 30 (por defecto) o 60 segundos. El motor no forma parte de
/v1/attest. No calcula puntos, firma, persiste ni decide admisión. El
informe contiene información cardíaca derivada potencialmente sensible.
Mantenerlo en memoria y fuera de logs, respuestas y Git.

## Interpretación

- available indica si se pueden calcular métricas. Sin dos muestras hay
  incertidumbre. Tiempos inválidos o no crecientes, BPM fuera del contrato
  entero 0–300 o más de 20000 muestras impiden el análisis. El llamante
  valida el resto del documento con el parser existente.
- time usa segundos desde la primera muestra. Las ventanas son semiabiertas
  y el extremo final pertenece a la última ventana. Se omiten ventanas
  vacías, contadas en emptyWindows. El desplazamiento permite ubicarlas
  sin reservar memoria proporcional al tiempo transcurrido.
- Cobertura estimada suma intervalos de hasta 10 s inclusive. Un intervalo
  mayor queda íntegramente desconocido. Esto permite analizar el ejemplo
  de 4F y es independiente del máximo de 60 s de admisión. No se interpolan
  BPM. Solo se comparan medianas de ventanas consecutivas completamente
  cubiertas y con al menos dos muestras cada una. null indica dato ausente.
- Distribuciones por muestra, sin ponderación temporal. Media, extremos,
  cuartiles interpolados sobre (n−1)p, rango intercuartílico y desviación
  absoluta mediana sin escalar. La mayor densidad de un tramo puede sesgar
  las estadísticas globales. changes usa diferencias con signo en BPM y
  pendientes absolutas en BPM/s sobre intervalos cubiertos. No mide HRV.
- Con al menos 12 diferencias se señalan pendientes superiores a Q3 + 3 IQR
  de esta misma serie cuando el cambio supera una unidad de BPM. patterns
  cuenta pares iguales y mesetas continuas de al menos 60 s. Busca bloques
  variables exactos de 2–8 muestras en tramos uniformes, con un mínimo de
  cuatro ciclos completos y 12 muestras. Conserva el tramo más largo y,
  en empate, el menor período. cycles cuenta bloques completos de muestras.
- anomaly señala un patrón revisable. uncertainty expresa falta de información
  o ambigüedad. contradiction indica incompatibilidad verificable con el
  contrato o el rango de admisión vigente de 35–220 BPM. Los indicadores
  experimentales pueden reflejar redondeo, actividad rítmica, suavizado,
  transiciones o fallos de adquisición. La ausencia de alertas tampoco
  demuestra actividad. No se evalúan movimiento, procedencia ni identidad.

## Reproducción desde oracle

```sh
npm run check
npm test
node --permission --allow-fs-read='*' --test --test-isolation=none test/temporal.test.ts test/anomalies.test.ts
node test/evidence-benchmark.ts
node test/benchmark.ts
```

El benchmark interno usa 3 calentamientos y 20 mediciones por combinación.
Alternancia uniforme, serie irregular determinista y muestras cada 60 s
cubren distintos costes de clasificación y ventanas. Los tamaños de 20000
son estructurales y exceden las cuatro horas de admisión. Los máximos de
RSS y heap muestreados pertenecen al proceso entero. El benchmark de 4F
mide otra ruta que incluye Hono, parser y firma. Comparar medianas para
estimar el orden de magnitud sin sumar percentiles como latencia observada.
El análisis utiliza O(n) memoria y O(n log n) tiempo por la ordenación para
cuantiles. Los siete desfases de periodicidad se recorren en tiempo lineal.
