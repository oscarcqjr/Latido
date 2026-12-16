# FIT · Evaluación preliminar sin red

Base documental consultada en 5F-A el 14 de diciembre de 2026, sin nuevas
consultas ni instalaciones en este subbloque. Véanse [actividad FIT](https://developer.garmin.com/fit/articles/file-types/activity.html)
y [codificación](https://developer.garmin.com/fit/articles/cookbook/encoding_activity_files.html).
La familia decoded-fit-like representa únicamente una hipótesis de actividad ya
decodificada en unidades del laboratorio. No reproduce mensajes binarios, nombres
de campos del SDK ni comportamiento garantizado de un reloj.

## Contrato que habría que validar

| Grupo                                             | Interpretación pendiente antes de admitir datos                                                                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cabecera, definiciones, identificación de archivo | Versión, arquitectura, tamaños, truncamiento, CRC y límites antes de reservar memoria. Un CRC válido no demuestra origen                                                              |
| Actividad, sesión, vuelta                         | Seleccionar caminata o carrera, identificar inicio y final, distinguir tiempo transcurrido de cronómetro activo y separar sesiones multideporte                                       |
| Registro temporal                                 | Distinguir UTC de hora local, época FIT de Unix, timestamps comprimidos, segundos y fracciones. Detectar duplicados, retrocesos y conflictos                                          |
| Frecuencia cardíaca                               | Confirmar BPM por registro, valores inválidos y huecos. Distinguir mensajes cardíacos comprimidos de lecturas ordinarias. No mezclar canales ni reconstruir BPM desde RR              |
| Pasos y ciclos                                    | Confirmar pasos individuales o ciclos, una o ambas piernas, acumulado o incremento, extremos, reinicios y pausas. Un total de vuelta no determina la distribución                     |
| Cadencia                                          | Confirmar unidades, componente fraccionario, escalas, promedio de intervalo frente a valor puntual. No duplicar automáticamente ciclos para obtener pasos/minuto                      |
| Eventos de cronómetro                             | Inicio, parada, reanudación, pausa automática y discontinuidades. Nunca comprimir el tiempo canónico para eliminar pausas                                                             |
| Dispositivo y extensiones                         | Distinguir reloj y sensores externos. Ignorar campos de desarrollador no interpretados sin conceder confianza. Descartar ubicación, identificación, número de serie y perfil personal |

Un archivo importado permanece P0. No se puede inferir captura común por
pertenecer al mismo contenedor. Exigir muestras sintéticas de referencia,
pruebas de truncamiento y límites de mensajes, memoria y CPU antes de abrir
una ruta binaria. No registrar contenido ni errores sin sanear.

## Candidatos para una auditoría futura F19

1. SDK oficial FIT de Garmin para JavaScript, candidato preferente para
   contrastar el perfil, escalas, eventos y campos comprimidos en Node.
   Comprobar licencia, versión, soporte ESM y TypeScript, valores inválidos,
   comportamiento con archivos dañados, consumo y dependencias transitivas.
2. fit-file-parser, candidato comunitario para comparación diferencial.
   Verificar si convierte unidades o fechas implícitamente, elimina mensajes,
   agrupa sesiones o tolera errores de CRC. Una coincidencia entre bibliotecas
   no sustituye vectores de referencia independientes.
3. Mantener representaciones sintéticas ya decodificadas. Es la única opción
   implementada. Permite probar compatibilidad temporal sin interpretar FIT.

Los nombres son candidatos, sin verificación actual de versiones, licencia,
mantenimiento ni vulnerabilidades. No hay biblioteca seleccionada o autorizada.
Antes de cualquier instalación revisar también scripts, procedencia, integridad
del paquete y posibilidad de ejecución aislada sin red. El uso de archivos
reales y las transformaciones ambiguas siguen fuera del alcance.
