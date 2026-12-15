# Política experimental de evidencia 5E

`latido-evidence-policy/0.1.0` interpreta indicadores de análisis v1 en memoria.
Solo se utiliza en investigación local con datos sintéticos. Ningún informe
autoriza una firma, puntúa a una persona o demuestra actividad física.

## Entrada y frontera de confianza

La única entrada de integración es `evaluateEvidence(input, movement, nowSeconds, format)`.
Recibe un objeto normalizado por los parsers v1, movimiento 5D opcional
(objeto, texto o bytes), reloj Unix entero en segundos y formato interno
`json` por defecto o `tcx` para el resultado del parser TCX. Usar objetos de
datos estables sin getters ni proxies. El adaptador controla formato y reloj.
No sustituye el control de transporte ni la validación de tokens numéricos
originales. No exponer como ruta HTTP.

Se aplican `parseSession` y `evaluate` sin copiar sus filtros. Se conserva
el primer rechazo de admisibilidad y se comprueba además la estructura de
movimiento. Ante rechazo se omite el análisis posterior y los requisitos
no evaluados quedan desconocidos. La calidad del registro no suma confianza.
Para entradas admisibles se reutiliza `analyzeMultimodal`. La doble validación
de movimiento permite consultar intervalos exactos sin cambiar el contrato
de 5D. No se guarda el informe multimodal.

## Resultado y precedencia

`ok: false` devuelve solo invalid_clock o analysis_failed, sin decisión.
`ok: true` incluye PolicyReportV1 con versión de informe, análisis y política,
modo experimental, resultado, requisitos, motivo principal y motivos de
catálogo con categoría, efecto, referencias y explicación. Sin datos de
entrada, tiempos, identificadores, hashes ni recuentos individuales.
El catálogo fija el orden y elimina duplicados. Los motivos pueden revelar
características cualitativas del registro. Mantenerlos internos y efímeros.

1. **rejected** ante estructura incompatible, verificación obligatoria fallida,
   vínculo contradicho o rechazo vigente de admisibilidad. Indica una regla
   incumplida sin atribuir intención.
2. **insufficient_evidence** ante cualquier requisito unsatisfied o unknown,
   o un bloqueo explícito. Las advertencias aisladas no bloquean.
3. **sufficient_evidence** requiere todos los requisitos satisfied y ningún
   bloqueo ni rechazo. Solo se alcanza en el laboratorio con supuestos simulados.

Las dos fuentes importadas son P0. Una ausente queda desconocida.
Ni la coincidencia de señales ni los metadatos elevan la procedencia.
Se exigiría P4 individual según 5D (origen, integridad, frescura y vinculación
a sesión) más verificación independiente de captura común. Dos vinculaciones
individuales no establecen esa relación. No hay verificador real. El reductor
`decide` opera sobre estados internos abstractos y no es un verificador ni
una frontera de autorización. Solo las pruebas traducen garantías hipotéticas
a estados superiores. No aceptar estados ni informes suministrados por clientes.

## Indicadores

- Ventanas de 30 s desde el inicio, desfase cero. Los retardos secundarios
  son descriptivos. Cobertura conjunta ≥80 % del tiempo completo, incluso
  observaciones de cero. No se imputa cobertura cardíaca en huecos >10 s.
- Al menos 12 ventanas completas con cobertura conjunta íntegra, sin conflicto,
  dos o más muestras y cadencia derivada o declarada disponible. Al menos
  seis transiciones contiguas en el mismo canal, sin sumar ambos canales.
- Ventanas comparables positivas por al menos 50 % de la duración total.
  Basta algún paso o cadencia declarada positiva en un canal completo.
  Se comprueba antes del redondeo. Es duración de ventanas con evidencia,
  no tiempo activo. Un solo paso puede marcar una ventana. Sin prorrateo,
  sin totales exteriores ni extrapolación de la última ventana parcial.
  Las comparaciones porcentuales usan productos enteros exactos.
- La periodicidad exacta detectada por 5C bloquea experimentalmente.
  Mesetas parciales, cambios atípicos, huecos y conflictos locales son avisos.
  Cuantización, pausas, sensores lentos y agregación pueden producirlos.
  Las señales inventadas conjuntamente pueden cumplir todos los criterios
  temporales. No existe validación científica de los umbrales.

## Transición pendiente

C1 y el mensaje firmado v1 no vinculan movimiento, procedencia ni versión
de política. La caché actual sigue con ORA-05. La simulación de pruebas usa
etiquetas ficticias para separar identidad de evaluación, evidencia, dominio,
perfil, versión y época de clave. No implementa huellas ni revocación.
Invalidar una entrada no invalida una firma entregada. Una futura activación
necesitaría una única puerta de emisión, retirar rutas antiguas y peticiones
en curso, conservar el bloqueo por C1 y coordinar rotación de clave o esperar
la expiración comprobada en cadena. O1–O11 siguen pendientes.

## Reproducción desde oracle/

```sh
npm run check
npm test
node --permission --allow-fs-read='*' --test --test-isolation=none test/policy-*.test.ts
node test/policy-benchmark.ts
```

El benchmark usa objetos sintéticos, cinco calentamientos y 40 mediciones
por etapa. Imprime tamaño, etapa y p50/p95 en ms por rango más próximo.
Base mide 5D, pure mide requisitos y decisión con análisis e intervalos ya
preparados, full incluye validación y admisibilidad sin transporte. El coste
adicional incluye validaciones repetidas. El recorrido de requisitos es
lineal en ventanas e intervalos. A 20 000 muestras separadas por un segundo
full rechaza por duración antes de 5D. El máximo admisible a 1 Hz es 14 401
muestras con 14 400 intervalos. No extrapolar a tráfico concurrente.
