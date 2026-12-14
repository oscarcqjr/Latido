# LATIDO

Estas reglas se aplican a todo el repositorio.

## Flujo de trabajo

- Responde y explica los cambios en español.
- Trabaja solo en la etapa autorizada. Modifica únicamente los archivos de su alcance. La aprobación del plan 3A–3F no autoriza su implementación.
- No hagas commits, push ni despliegues sin autorización expresa.
- Verifica las APIs de Gno v1.8.1 en el código fuente local y mediante pruebas. Distingue lo observado en las fuentes de lo demostrado en ejecución.
- Ejecuta las pruebas pertinentes e informa de los resultados reales, incluidos fallos, bloqueos y comprobaciones pendientes.
- Mantén las rutas provisionales de los módulos hasta definir el namespace definitivo.

## Protocolo, privacidad y límites

- Respeta estrictamente `docs/PROTOCOL.md`, `docs/SESSION_HASH_DECISION.md` y los vectores congelados de `docs/protocol/`. No modifiques los vectores congelados. No cambies decisiones criptográficas aprobadas sin autorización. Los cambios del mensaje firmado o de C1 requieren una nueva versión del protocolo.
- Reutiliza `pulseattest.Message` y `pulseattest.Verify`. Valida los campos antes de construir el mensaje.
- No introduzcas tokens, pagos reales, almacenamiento de datos cardíacos ni funciones ajenas al alcance. Las recompensas son simbólicas.
- Nunca incorpores a Git claves privadas, secretos ni datos biométricos identificables. Usa datos sintéticos en las pruebas.
- Documenta riesgos y limitaciones. C1 detecta repeticiones exactas. Cambiar una muestra o desplazar los tiempos puede producir otro hash. La firma del oráculo no demuestra que una persona haya realizado el ejercicio ni que el sensor sea auténtico.

## Diseño aprobado del realm

- La cuenta que despliega el realm es la administradora. Solo ella puede configurar la clave pública del oráculo y administrar desafíos.
- Cada desafío tiene ID, nombre, estado activo, expiración y fecha de creación.
- `SubmitProof` recibe `challengeID`, `sessionHash`, `score`, `expires` y `signature`. Obtén el usuario, `chainID` y `realmPath` del contexto autenticado.
- El oráculo fija `expires` al firmar sumando 900 segundos a su reloj. El realm exige `expires > tiempo del bloque` en segundos Unix. Una clave comprometida permitiría firmar vencimientos más lejanos que superarían esta comprobación.
- Cada `sessionHash` solo puede aceptarse una vez globalmente. Permite como máximo una reclamación por usuario, desafío y día UTC.
- Acumula puntos por pruebas aceptadas. Calcula la racha por días UTC consecutivos con pruebas aceptadas. Varias pruebas el mismo día cuentan como un solo día. `StreakOf` devuelve 0 si la última actividad es anterior a ayer UTC.
- `HasProof(user, challengeID)` consulta la existencia histórica de una prueba aceptada, independientemente del día.
- El historial sigue un orden numérico estable con un máximo de 50 registros por página.
- `Render` incluye inicio, desafío, usuario y prueba. Emite `ProofAccepted` al aceptar una prueba.

## Comprobaciones técnicas obligatorias

- Investiga y demuestra con pruebas cómo impedir reclamaciones procedentes de otros realms. Contrasta una llamada directa de la cuenta con una llamada intermediada por otro realm.
- Investiga el mensaje vacío en `pulseattest.Verify` con una firma válida del mensaje vacío y con una firma de otro mensaje. Contrasta ambos resultados con PA-02 sin modificar los vectores congelados.
