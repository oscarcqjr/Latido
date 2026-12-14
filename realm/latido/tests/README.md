# Pruebas locales de LATIDO 3A

Desde la raíz del repositorio, ejecuta las pruebas unitarias y la integración por separado.

```sh
(cd package/pulseattest && gno test -v .)
(cd realm/latido && gno test -v .)
python3 realm/latido/tests/integration.py
```

## Requisitos

- Python 3.11 o posterior con la biblioteca estándar y las aserciones habilitadas. No uses `-O`.
- `gno`, `gnodev` y `gnokey` de Gno v1.8.1 en el PATH. El script comprueba la versión de `gno`. Las otras herramientas deben proceder de la misma instalación. Se utilizan los formatos de salida de esa versión.
- Un sistema compatible con sockets Unix, permisos para procesos y conexiones locales, un directorio temporal escribible con ruta corta y un reloj local estable. El nodo utiliza el identificador predeterminado `dev`.
- El checkout completo con el marcador `gnowork.toml`, los módulos provisionales y el vector de atestación de `docs/protocol/`.

El script utiliza cuentas sintéticas, un llavero temporal, gas de desarrollo y un socket RPC privado por escenario. No necesita claves personales, fondos reales ni servicios externos. Al salir solicita la terminación del proceso hijo de `gnodev`. Si no termina en diez segundos, fuerza la finalización de ese hijo y espera su cierre. Los recursos temporales se liberan mediante gestores de contexto. Una interrupción forzosa de Python puede impedir esa limpieza.

## Qué se comprueba

1. Una prueba Gno generada en un directorio temporal carga todos los casos positivos del JSON congelado y llama a `pulseattest.Message` y `pulseattest.Verify` desde el realm. El comando unitario por sí solo no genera esta prueba.
2. El primer nodo carga los archivos de producción y su manifiesto sin instrumentación. El segundo usa otro directorio y otras cuentas. Solo este último añade `Probe` para inspeccionar el contexto y `Rollback` para escribir y provocar un fallo deliberado.
3. Ambos nodos prueban la cuenta desplegadora, la clave, la gestión de desafíos y las tres operaciones administrativas desde otra cuenta, un realm intermediario y `MsgRun`. Cada rechazo debe producirse en `DeliverTx` con el motivo esperado. Se omite la simulación previa.
4. Antes y después de cada rechazo se comparan las respuestas JSON de `vm/qeval_json` para el administrador, la clave y el mapa completo, incluidas las referencias persistentes y sus hashes. Se verifican por separado los campos de desafíos independientes, incluido un nombre con `|`. La comparación se limita al estado de LATIDO y excluye gas y secuencias de las cuentas.
5. Los tests unitarios avanzan el tiempo de la VM en pasos de cinco segundos. La integración consulta la cabecera del bloque de cada transacción temporal por su altura. El reloj local solo sirve para programar los envíos. En una máquina muy cargada puede perderse la ventana de un segundo. Si la altura del rechazo no corresponde al segundo exacto de expiración, la prueba falla.

## Límites conocidos

- La configuración valida 64 caracteres hexadecimales y decodifica 32 bytes. Una clave de ese tamaño puede ser inutilizable. El verificador nativo rechaza claves de orden pequeño. Una clave mal configurada puede interrumpir las verificaciones hasta su sustitución.
- Los nombres deben tener contenido distinto de la cadena vacía. Se admiten espacios, controles y separadores. No hay un máximo específico del proyecto. Una interfaz futura deberá tratar estos nombres como datos y escapar su presentación.
- El tiempo no cambia automáticamente el indicador de actividad almacenado. La activación exige vigencia y la desactivación sigue permitida después de expirar. Cualquier comprobación futura de elegibilidad debe considerar actividad y vigencia juntas.
- La integración solo demuestra el comportamiento local de esta versión de Gno. El workspace permite resolver las rutas provisionales durante las pruebas y no publica dependencias.
