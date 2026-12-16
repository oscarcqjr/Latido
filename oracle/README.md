# Oráculo local LATIDO v1

Servicio de desarrollo con Node 26, TypeScript nativo, Hono, Zod y saxes.
Usar exclusivamente sesiones y cuentas sintéticas. Desde la raíz del repositorio,
con Node 26.14, npm, Python 3.10+, Go y Gno v1.8.1 (gno, gnodev y gnokey en PATH):

```sh
(cd oracle && npm ci --ignore-scripts && npm run check && npm test)
python3 -B oracle/test/transport.py
python3 -B oracle/test/e2e.py
(cd oracle && node test/benchmark.ts)
(cd package/pulseattest && gno test .)
(cd realm/latido && gno test .)
python3 realm/latido/tests/integration.py
(cd docs/protocol/check && npm ci && npm test)
(cd docs/protocol/check/go && go test -count=1 ./...)
```

Si el entorno bloquea los subprocesos del corredor de referencia, ejecutar
`node --test --test-isolation=none *.test.mjs` desde docs/protocol/check.
Las pruebas de transporte usan un proceso hijo en 127.0.0.1 y comprueban
Content-Length, chunked, ambos límites de tamaño, Origin vacío, desconexiones,
pérdida de respuesta, concurrencia y recuperación. Solo se espera el puerto en
stdout y nada en stderr. Se revisan las claves de las respuestas y un marcador
sintético. Esto cubre los errores ejercitados, sin garantizar el comportamiento
de toda excepción interna posible del adaptador.

La integración requiere además sockets Unix. Reutiliza el entorno temporal
de 3F sustituyendo solo la carga del benchmark. Arranca el realm original y un
servidor en puerto aleatorio. Crea dos desafíos y envía una sesión JSON y otra
TCX con muestras distintas. Comprueba dos aceptaciones de 81 puntos, una por
desafío, los cinco atributos exactos de cada ProofAccepted (día UTC obtenido
del bloque por RPC), reintentos HTTP y rechazo de cada replay en el realm
con comparación del estado persistente. Total esperado de 162 puntos.

## API

Ejecutar `cd oracle && npm start`. Solo 127.0.0.1:8787. Se rechaza NODE_ENV=production.
Sin variables de entorno se mantiene dev y gno.land/r/dev/latido.
Para las demostraciones de red, LATIDO_PROFILE admite onyx o mainnet
junto con LATIDO_DEPLOYER, una dirección pública Gno con checksum válido.
El dominio queda fijo al arrancar. Consulta [el procedimiento](../DEPLOY.md).
La validación del namespace reutiliza docs/protocol/check/lib.mjs.
Cada arranque genera un par Ed25519 efímero. El administrador del realm
debe registrar la nueva clave al reiniciar.

- GET /v1/pubkey devuelve publicKey en hexadecimal minúsculo (64 caracteres).
- POST /v1/attest recibe UTF-8 application/json según el
  [esquema congelado](../docs/protocol/normalized-session.v1.schema.json)
  o application/xml con cabeceras X-User y X-Challenge-Id.
  Se comprueba el patrón de dirección v1, sin verificar checksum ni posesión.
  El realm determina el llamante, el desafío activo y su vigencia.
- La respuesta incluye chainId, realmPath, challengeId, user, sessionHash,
  score, expires y signature (128 caracteres hexadecimales). Usar en
  SubmitProof los argumentos challengeId, sessionHash, score, expires, signature.
  Se firma el mensaje UTF-8 v1 sin prehash con vencimiento al firmar + 900 s.
- Errores JSON con error. 400 indica entrada inválida, 403 Origin presente,
  409 conflicto de identidad o dominio, 413 cuerpo excesivo, 415 tipo o codificación no admitidos,
  422 filtro incumplido y 503 capacidad agotada. Sin eco de muestras.

## Perfil TCX

Según el [esquema Garmin TCX v2](https://www8.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd),
Creator es opcional y HeartRateBpm puede faltar. Este lector exige una sola
Activity en Activities, Creator con xsi:type Device_t del espacio TCX y Name
no vacío, y Time y HeartRateBpm/Value en cada Lap/Track/Trackpoint.
Usa el orden del archivo, deriva los extremos de las muestras y descarta
los metadatos ajenos al cálculo. No valida todo el XSD. Rechaza DTD, CDATA,
instrucciones de procesamiento, profundidad superior a 24, más de 120000
elementos o más de 32 atributos por elemento. El lector limita profundidad,
cantidad y longitud local del nombre en opentagstart y cuenta cada atributo
en attribute. saxes ya ha leído el nombre o atributo individual cuando notifica
el evento. El límite de bytes sigue siendo necesario. Solo se probaron datos
sintéticos.

TriggerMethod Manual describe una vuelta. TCX carece de un indicador equivalente
a manualEntry. Internamente se conserva como desconocido (null) y app queda
vacía. JSON exige el booleano y se rechaza true. Ningún metadato autentica
un sensor. Se truncan las fracciones TCX en UTC Z y se rechazan duplicados
o retrocesos. JSON exige segundos enteros UTC Z y coherencia D4.

El campo device debe tener contenido después de trim y un máximo de 200
puntos de código Unicode bien formados. Algunos controles o caracteres
invisibles como U+200B satisfacen esta política. No se infiere una identidad
ni se garantiza texto visible. Las reglas sintácticas de XML y JSON difieren.

Los números JSON se validan con el lexema original que entrega Node 26 al
reviver de JSON.parse. Se descuentan los ceros finales de la mantisa antes de
comparar la escala con el exponente. 8.0e1 y 800e-1 representan 80, mientras que
80.000000000000001 se rechaza aun cuando Number lo redondearía.

## Política provisional

Límite de 2000000 bytes por cuerpo, 2–20000 muestras, BPM entero estructural
0–300 y aceptado 35–220. Se exige dispositivo no vacío, variación de BPM,
inicio dentro de las últimas 72 horas y fin hasta el segundo actual inclusive.
Para D segundos entre extremos, N muestras y G segundos de separación máxima,
se exige 600 ≤ D ≤ 14400, 60 × (N − 1) ≥ 6 × D y G ≤ 60.

```text
recordQualityScore = 60 + min(20, floor(D / 90))
                        + min(10, floor(60 × (N − 1) / D))
                        + max(0, 10 − floor(G / 6))
```

Se firma como score (70–100). El mínimo alcanzable con estos filtros es 72.
Mide calidad y continuidad del registro. Una sesión sedentaria o fabricada
puede pasar. No demuestra intensidad, autoría ni ejercicio real.

## Privacidad y confianza

- C1 incluye extremos y todas las muestras, excluye usuario, desafío y fuente.
  El realm acepta una sesión exacta una sola vez globalmente. Cambiar un BPM
  o desplazar los tiempos puede producir otro hash. El hash público permite
  contrastar una sesión conocida. La dirección, puntuación y desafío son públicos.
- Hasta 10000 atestaciones vigentes en memoria, indexadas por C1. Solo se
  conserva la respuesta firmada. Tras validar la estructura y calcular C1, un
  reintento con mismo usuario, desafío y dominio devuelve la misma respuesta
  HTTP 200 sin volver a firmar ni extender expires. Se puede recuperar incluso
  si el inicio acaba de cruzar las 72 horas. Los metadatos de fuente no forman
  parte de la identidad C1. Otra identidad o dominio recibe 409. El dominio es
  fijo e inaccesible desde la petición.
- Al llegar a expires se requiere una evaluación nueva con todos los filtros.
  La purga revisa las entradas cuando llega el menor vencimiento, tanto antes
  de consultar como por temporizador cada segundo. Un reloj que retrocede
  puede prolongar la vigencia observada. La purga no depende del orden de
  inserción. La liberación de memoria depende del runtime. Una caché llena
  permite recuperar respuestas activas y devuelve 503 para nuevas emisiones.
- Cada instancia tiene su propia caché y clave. Un reinicio pierde ambas.
  La API no comprueba que el cliente controle la dirección. Quien conozca las
  muestras podría anticipar una solicitud. Solo el realm impone la unicidad
  persistente y comprueba al reclamante.
- Sin archivos de sesiones, logs de cuerpos ni exportación de la clave privada.
  Los objetos quedan disponibles para recolección de basura. JavaScript no
  garantiza borrado físico inmediato. No habilitar volcados o trazas de cuerpos.
- Hasta 12 conexiones e inactividad de 15 segundos. No hay autenticación HTTP,
  cuotas por cliente, custodia de producción ni protección integral contra
  saturación. No exponer el puerto. Una clave comprometida permitiría firmar
  puntuaciones inventadas o vencimientos largos que el realm no puede distinguir.

## Medición local reproducible

Desde oracle ejecutar `node test/benchmark.ts` con Node 26.14.0. El programa
emite seis objetos JSON con 20 peticiones secuenciales por lote y una pausa
de 2 ms entre ellas. Usa Hono en memoria, sin sockets ni Gno. Prepara cuerpos
sintéticos con un segundo entre muestras. Cada éxito usa un hash distinto y
firma. Los rechazos tardíos usan un último BPM de 221 o demasiados atributos
en Creator. El TCX válido grande ocupa 1498044 bytes.

Resultados de una ejecución local. Las latencias y el retardo del bucle son
milisegundos. CPU suma usuario y sistema por lote en ms. RSS y heap son los
máximos observados en MiB tras cada solicitud, en un mismo proceso.

| Formato | Muestras | Rechazos | p50 | p95 | CPU | RSS | Heap | Retardo p95 | Retardo máx. |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| JSON | 601 | 0 | 2.70 | 7.99 | 133.15 | 109.93 | 23.78 | 7.84 | 24.08 |
| JSON | 14401 | 0 | 44.46 | 56.51 | 1207.21 | 209.89 | 90.98 | 57.11 | 77.79 |
| JSON | 14401 | 20 | 44.29 | 53.60 | 1090.80 | 258.77 | 132.24 | 49.12 | 57.28 |
| TCX | 601 | 0 | 6.25 | 12.11 | 231.56 | 262.77 | 143.39 | 12.84 | 19.74 |
| TCX | 14401 | 0 | 128.91 | 135.99 | 2994.99 | 307.64 | 115.89 | 136.05 | 155.06 |
| TCX | 14401 | 20 | 104.18 | 149.74 | 2606.03 | 354.76 | 169.35 | 147.98 | 151.91 |

Los números incluyen el efecto de los lotes anteriores, los cuerpos preparados
y la recolección de basura. No miden máximos instantáneos ni el coste aislado
por solicitud. La muestra es pequeña y no determina un techo de carga. El
procesamiento síncrono de TCX grande puede retrasar otras solicitudes. El
servicio no fija cuotas de CPU o memoria ni un plazo absoluto de recepción.
Mantenerlo en desarrollo local.
