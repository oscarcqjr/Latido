# LATIDO · Realm v1

Módulo provisional `gno.land/r/dev/latido`, probado localmente con Gno v1.8.1. Importa `gno.land/p/example/pulseattest` mediante el workspace de la raíz. El [protocolo v1](../../docs/PROTOCOL.md) y la [decisión C1](../../docs/SESSION_HASH_DECISION.md) definen el mensaje y el hash. Para reproducir la validación consulta las [pruebas locales](tests/README.md).

## Escrituras

Las cuatro operaciones exigen una llamada directa mediante `MsgCall`. El parámetro Gno `cur realm` lo proporciona la VM y se omite en la tabla. Las validaciones fallidas producen un `panic` y la transacción se rechaza.

| Operación | Quién | Efecto |
|---|---|---|
| `SetOracleKey(keyHex string)` | Administrador | Instala o sustituye la clave pública Ed25519 de 32 bytes expresada en hexadecimal |
| `CreateChallenge(id, name string, expires int64)` | Administrador | Crea un desafío activo con ID único, nombre no vacío y vencimiento futuro en segundos Unix |
| `SetChallengeActive(id string, active bool)` | Administrador | Cambia la actividad sin extender el plazo. Permite desactivar tras vencer |
| `SubmitProof(challengeID, sessionHash string, score int, expires int64, signature string)` | Cuenta reclamante | Registra una prueba válida, actualiza las estadísticas y emite un evento |

La cuenta que crea el paquete se guarda durante la inicialización mediante `unsafe.OriginCaller()`. Cada escritura llama directamente a `runtime.AssertOriginCall()` y obtiene la cuenta de `cur.Previous().Address()`. Las llamadas intermediadas y `MsgRun` se rechazan. El realm no admite relayers.

### Aceptación

1. El realm obtiene cadena, ruta, usuario y hora del bloque del entorno de ejecución. Comprueba la sintaxis v1, la existencia, actividad y vigencia del desafío, el rango 70–100, el hash de 64 caracteres hexadecimales en minúsculas y la expiración estrictamente futura.
2. Reconstruye el mensaje con `pulseattest.Message` y verifica la firma hexadecimal de 64 bytes con `pulseattest.Verify` usando la clave vigente. Una rotación puede invalidar firmas pendientes.
3. Comprueba que el hash sea nuevo en todo el realm y que el usuario no haya reclamado ese desafío el mismo día UTC. Los índices conservan el último día por pareja y los registros históricos por hash. Se presupone tiempo de cadena no decreciente y se rechaza el retroceso de día por usuario.
4. Suma el valor firmado de `score` como puntos simbólicos. El día es la parte entera inferior del tiempo Unix del bloque dividida por 86400. Varias aceptaciones en un día suman puntos y cuentan como un solo día de racha. Un día consecutivo incrementa la racha y un intervalo mayor la reinicia en uno.
5. Emite `ProofAccepted` con atributos de texto `user`, `challengeID`, `sessionHash`, `score` y `day`. El día corresponde a la aceptación. Quien consuma eventos debe comprobar también la cadena, la ruta emisora y el éxito de la transacción.

La fórmula de puntos y el orden ascendente de las páginas son decisiones locales de implementación. No hay tokens ni transferencias de recompensas.

## Consultas públicas

Los usuarios se indican como cadenas de dirección Gno. Los contadores y puntos de cuentas sin registros valen cero.

| Función | Resultado |
|---|---|
| `ChallengeByID(id)` | `(Challenge, bool)` con indicador de existencia |
| `ChallengeCount()`, `Challenges(offset, limit)` | Total y página por orden de creación |
| `ProofByHash(hash)` | `(Proof, bool)` con indicador de existencia |
| `ProofCount()`, `ProofCountOf(user)` | Cantidad global y por cuenta |
| `History(offset, limit)`, `HistoryOf(user, offset, limit)` | Páginas globales y por cuenta, en orden de aceptación |
| `HasProof(user, challengeID)` | Existencia histórica, incluso si el desafío ya venció |
| `PointsOf(user)` | Puntos acumulados como `int64` |
| `StreakOf(user)` | Días consecutivos. Devuelve cero si la última aceptación fue anterior a ayer UTC |

`Challenge` expone `ID`, `Name`, `Active`, `Expires` y `CreatedAt`. El campo `Active` es administrativo. Para determinar vigencia se debe comprobar también `Expires` frente al tiempo de bloque.

`Proof` expone `Number`, `User`, `ChallengeID`, `SessionHash`, `Score` y `Day`. El número global empieza en 1. El desplazamiento de página empieza en 0, también en los resultados por usuario. Se devuelven hasta 50 elementos. Desplazamientos negativos o fuera de rango y límites no positivos devuelven una página vacía. Las nuevas aceptaciones se agregan al final.

### Presentación

`Render` admite la ruta vacía, `challenge/<id>`, `user/<dirección>` y `proof/<hash>`. El inicio muestra los primeros diez desafíos y las diez últimas pruebas. La vista de usuario muestra estadísticas y hasta diez pruebas recientes. Las rutas inválidas no se reflejan en la respuesta. Los nombres se presentan como texto con puntuación codificada, controles sustituidos y truncamiento visual a partir de 160 bytes, respetando los límites de caracteres. Las consultas de datos devuelven el nombre original y cada interfaz debe escapar su salida.

## Confianza y limitaciones

- El realm comprueba una declaración del oráculo. No autentica al deportista ni al sensor. C1 evita reutilizar contenido idéntico incluso entre cuentas o desafíos. Modificar un BPM o desplazar timestamps puede producir un hash diferente.
- El oráculo fija `expires = hora de firma + 900`. El realm solo conoce el vencimiento firmado y exige que sea posterior al bloque. Una clave comprometida puede firmar datos falsos o plazos más largos. La administración también es de confianza.
- La configuración de clave solo valida formato y longitud. Una clave inutilizable puede interrumpir la verificación. Los nombres no tienen un límite de longitud propio y pueden contener espacios o controles.
- La dirección, el hash, la puntuación, el desafío y el día de aceptación son públicos y correlacionables. Los argumentos de las transacciones, incluidas firmas y expiraciones, también pueden ser públicos. El realm no recibe muestras cardíacas ni metadatos del dispositivo.
- Los mapas e índices crecen con el uso. La paginación limita el número de resultados y no garantiza costes constantes de almacenamiento o gas. Las pruebas usan nodos locales nuevos, sin migración de estado ni estimaciones de capacidad de producción.
