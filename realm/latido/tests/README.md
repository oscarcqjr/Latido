# Pruebas locales de LATIDO 3A–3F

Desde la raíz del repositorio, ejecuta las pruebas unitarias y la integración por separado.

```sh
(cd package/pulseattest && gno test -v .)
(cd realm/latido && gno test -v .)
python3 realm/latido/tests/integration.py
(cd package/pulseattest && gno fmt -diff . && gno lint .)
(cd realm/latido && gno fmt -diff . && gno lint .)
(cd docs/protocol/check && node --test *.test.mjs)
(cd docs/protocol/check/go && go test -count=1 ./...)
```

## Requisitos

- Node.js 20 o posterior para el firmante de pruebas y las regresiones. La suite de referencia requiere las dependencias de `docs/protocol/check` instaladas mediante `npm ci` en ese directorio. Para las comprobaciones Go, consulta su `go/go.mod`. Se verificó con Node 26.14.0 y Go 1.27.5.
- Python 3.11 o posterior con la biblioteca estándar y las aserciones habilitadas. No uses `-O`.
- `gno`, `gnodev` y `gnokey` de Gno v1.8.1 en el PATH. El script comprueba la versión de `gno`. Las otras herramientas deben proceder de la misma instalación. Se utilizan los formatos de salida de esa versión.
- Un sistema compatible con sockets Unix, permisos para procesos y conexiones locales, un directorio temporal escribible con ruta corta y un reloj local estable. El nodo utiliza el identificador predeterminado `dev`.
- El checkout completo con el marcador `gnowork.toml`, los módulos provisionales y el vector de atestación de `docs/protocol/`.

La validación de integración utiliza cuentas sintéticas, un llavero temporal, gas de desarrollo y un socket RPC privado por escenario. No necesita claves personales, fondos reales ni servicios externos. Al salir solicita la terminación del proceso hijo de `gnodev`. Si no termina en diez segundos, fuerza la finalización de ese hijo y espera su cierre. Los recursos temporales se liberan mediante gestores de contexto. Una interrupción forzosa de Python puede impedir esa limpieza.

## Qué se comprueba

1. Una prueba Gno generada en un directorio temporal carga todos los casos positivos del JSON congelado y llama a `pulseattest.Message`, `pulseattest.Verify` y la validación del realm con un bloque sintético anterior al vencimiento y otro en el segundo exacto de expiración. El comando unitario por sí solo no genera esta prueba.
2. El primer nodo carga los archivos de producción y su manifiesto sin instrumentación. El segundo usa otro directorio y otras cuentas. Solo este último añade `Probe`, `Rollback` y `RollbackProof`. La última función se genera copiando el cuerpo de `SubmitProof` en el directorio temporal. Tras verificar una firma válida, escribir los cinco mapas y emitir el evento, comprueba las entradas y provoca un fallo identificado de forma inequívoca. Se exige una lista de eventos vacía en la respuesta fallida, ausencia de la prueba y estado intacto. Se vuelve a presentar la misma firma mediante `SubmitProof` y se exige una aceptación con un único evento seguida de un rechazo por hash duplicado.
3. Ambos nodos prueban la cuenta desplegadora, la clave, la gestión de desafíos y las tres operaciones administrativas desde otra cuenta, un realm intermediario y `MsgRun`. Cada rechazo debe producirse en `DeliverTx` con el motivo esperado. Se omite la simulación previa.
4. Antes y después de cada rechazo se comparan las respuestas JSON de `vm/qeval_json` para el administrador, la clave y los siete mapas de estado en una sola consulta por captura, incluidas las referencias persistentes y sus hashes. Se verifican por separado los campos de desafíos independientes, incluido un nombre con `|`. La comparación se limita al estado de LATIDO y excluye gas y secuencias de las cuentas.
5. Los tests unitarios avanzan el tiempo de la VM en pasos de cinco segundos. La integración consulta la cabecera del bloque de cada transacción temporal por su altura. El reloj local solo sirve para programar los envíos. En una máquina muy cargada puede perderse la ventana de un segundo. Se permiten hasta tres intentos con desafíos independientes si el bloque llegó tarde. La prueba exige al menos un rechazo en el segundo exacto en cada nodo.
6. `sign.mjs` genera una clave Ed25519 efímera por escenario y firma casos sintéticos de forma independiente. Solo devuelve la clave pública y las firmas. La misma atestación se prueba por otro realm, por `MsgRun` y por llamada directa. Se comprueban alteraciones del dominio y los campos, caducidad, repetición global y límite diario. La prueba diaria compara el día de las cabeceras de los bloques de ambas transacciones. Una aceptación legítima al cruzar medianoche reinicia el escenario una sola vez con un nodo limpio. Una segunda aceptación en el mismo día o un rechazo por límite diario en días distintos hacen fallar la prueba. Cada aceptación exige un único `ProofAccepted` de LATIDO con los cinco atributos esperados. Se consultan estadísticas, historiales y las cuatro vistas por RPC.
7. Las pruebas unitarias de Gno simulan el paso por medianoche, la ventana de ayer, la pérdida y reinicio de racha, y páginas sobre 55 registros. La integración no cambia el reloj de la máquina ni adelanta días en el nodo. El presupuesto de 50 millones de gas corresponde al entorno local y no es una recomendación de red pública.

8. Las consultas de `ProofByHash` y `ChallengeByID` conservan los dos retornos. Se valida el tipo, el booleano de existencia y cada campo, incluidos los valores cero en ausencias. Las referencias persistentes se resuelven por `vm/qobject_json` cuando corresponde.
9. La prueba temporal de vectores ejecuta también las pruebas unitarias en orden alfabético e inverso con una entrada de control en `challengeIndex`. `TestClaimCounterLimits` fuerza el límite de puntos y contador individual, comprueba el máximo representable y conserva todas las entradas previas al rechazar desbordamientos. No se materializa un mapa con el máximo de entradas para forzar el contador global derivado de `len(proofs)`.

## Benchmark de gas y consultas

Desde la raíz, con los mismos requisitos y sin un nodo externo, ejecuta

```sh
python3 realm/latido/tests/integration.py --benchmark 1 10 50 100
```

El modo de medición utiliza el realm original en un único nodo local nuevo. Acepta tamaños enteros positivos estrictamente crecientes. Crea un desafío por prueba y usa una misma cuenta con score 85 y hashes sintéticos distintos. Cada lote de hasta 50 firmas usa una clave efímera nueva. Se comprueban el total de pruebas, desafíos y puntos. La salida contiene un objeto JSON por tamaño. El gas corresponde a la última transacción de cada tipo, sin incluir la rotación. El incremento de bytes corresponde únicamente a esa aceptación.

Cada tiempo es la mediana de tres consultas `vm/qeval_json` en milisegundos, incluido el arranque de `gnokey`, la comunicación local y la decodificación. Se valida el número de registros. Se consulta el último registro, las primeras y últimas páginas del historial global, la última página del usuario y la última página de desafíos. Cada página contiene hasta 50 resultados.

### Ejecución local de referencia con Gno v1.8.1

| Registros | Gas creación | Gas aceptación | Δ bytes | Último | Primera | Última | Usuario | Desafíos |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 3345793 | 8341938 | 2110 | 28,96 | 26,32 | 27,37 | 30,42 | 28,91 |
| 10 | 3469210 | 8798941 | 1450 | 29,70 | 29,44 | 29,97 | 31,17 | 29,92 |
| 50 | 4017016 | 10261154 | 1452 | 28,94 | 36,37 | 35,45 | 39,99 | 33,52 |
| 100 | 4701282 | 12165858 | 1453 | 30,44 | 32,74 | 35,56 | 35,75 | 32,84 |

Esta ejecución mezcla crecimiento de pruebas y desafíos. Las mediciones de latencia incluyen carga del sistema y pueden variar. Hasta 50 entradas, la primera y última página coinciden. No se mide gas de consultas RPC, lecturas en frío, concurrencia, múltiples reclamantes ni capacidad máxima. Para ampliar la muestra considera el coste de dos transacciones por registro, el saldo local, la vigencia de cada lote y el límite de gas. No extrapoles esta muestra a 10 000 registros.

## Límites conocidos

- La configuración valida 64 caracteres hexadecimales y decodifica 32 bytes. Una clave de ese tamaño puede ser inutilizable. El verificador nativo rechaza claves de orden pequeño. Una clave mal configurada puede interrumpir las verificaciones hasta su sustitución.
- Los nombres deben tener contenido distinto de la cadena vacía. Se admiten espacios, controles y separadores. No hay un máximo específico del proyecto. Una interfaz futura deberá tratar estos nombres como datos y escapar su presentación.
- El tiempo no cambia automáticamente el indicador de actividad almacenado. La activación exige vigencia y la desactivación sigue permitida después de expirar. `SubmitProof` comprueba actividad y vigencia juntas.
- La integración solo demuestra el comportamiento local de esta versión de Gno. El workspace permite resolver las rutas provisionales durante las pruebas y no publica dependencias.

- Los nombres Unicode pueden parecer idénticos o combinar caracteres de alfabetos distintos. Conviene conservar el ID canónico visible. Los nombres extensos aumentan el almacenamiento y el tamaño de consultas aunque se abrevien en la presentación.
- Las pruebas verifican Markdown y la respuesta de `vm/qrender`. Falta comprobar el HTML final y los enlaces tras el procesamiento completo de Gnoweb en navegador.
