# CIEL Playlist Bridge

## Primera entrega

Spotify es el único origen previsto para la primera integración. El código de esta entrega vive en `src/shared/playlist-bridge/`. Valida enlaces, compara metadatos y construye un plan ordenado a partir de decisiones por pista. Estas funciones se pueden ejecutar con datos de prueba. La interfaz, OAuth, la cola persistente, la escritura en Navidrome y los proveedores de audio se diseñan aquí para la fase siguiente.

## Arquitectura existente

- **Procesos.** Electron tiene `src/main` para servicios de escritorio y `src/preload` para el puente tipado `window.api`. El renderer React también se compila para web. `src/remote` es el cliente de control remoto. La ventana principal configura `sandbox: true`, `contextIsolation: true` y `nodeIntegration: false`. DLNA tiene un ejemplo de `spawn` con argumentos separados para FFmpeg en `src/main/features/core/dlna/index.ts`.
- **Biblioteca.** El renderer usa `api.controller` y React Query. Navidrome usa su API nativa para crear y añadir a playlists, y delega búsqueda, mediante `search3`, y `setPlaylistSongs` al controlador Subsonic. Jellyfin tiene su propio controlador. Las tres normalizaciones exponen la duración de `Song` en milisegundos. Las mutaciones en `src/renderer/features/playlists/mutations/` invalidan la caché de playlists.
- **Persistencia y reproducción.** CIEL separa los perfiles de Electron de desarrollo y producción. Main usa `electron-store` y dispone de `safeStorage`. El renderer usa Zustand y ofrece `idbStateStorage` en `src/renderer/store/utils.ts`. La cola de reproducción usa IndexedDB con su propia lógica de persistencia y entradas únicas. La importación puede usar un registro de trabajos independiente de esa cola.
- **Herramientas.** El manifiesto declara Electron 43, React 19, TypeScript 5.9, Vite 7, electron-vite 5 y pnpm 11.5.2. La máquina de desarrollo tiene Node 24.24.0. El CI ejecuta lint y typecheck. Las pruebas de este módulo usan `node:test` sin dependencias adicionales.

## Responsabilidades

| Pieza | Contrato y ubicación |
| --- | --- |
| SpotifyPlaylistProvider | Main inicia autorización con el navegador del sistema. Usa la API oficial para devolver título, portada, enlace de atribución y una secuencia paginada de ocurrencias. Cada una lleva su posición de origen, metadatos normalizados cuando estén disponibles y, si aplica, el motivo de indisponibilidad. El parser inicial extrae el ID de un enlace HTTPS de playlist en `open.spotify.com`. |
| LibraryMatcher | El renderer obtiene candidatos del servidor fijado al iniciar el trabajo mediante `api.controller.search`. Proyecta `Song` al contrato del comparador compartido y excluye pistas marcadas como ausentes del servidor. El comparador existente clasifica por título, artistas, álbum y duración, conservando las variantes en los títulos completos. «Exacta» indica evidencia fuerte dentro de los candidatos consultados. Empates y versiones alternativas requieren revisión. |
| DownloadProvider | Capacidad opcional de escritorio. Un proveedor futuro recibe una fuente autorizada elegida por el usuario y devuelve un archivo preparado o un error por ocurrencia. La selección de un archivo local usa el diálogo existente en main. La búsqueda y escritura de playlists pueden funcionar con la biblioteca indexada aunque esta capacidad no esté disponible. |
| DependencyManager | Main detecta ejecutables y versiones con sondas de solo lectura y verifica compatibilidad con una matriz comprobada por plataforma. Devuelve estados ausente, incompatible o disponible. Una eventual instalación aislada se inicia tras consentimiento explícito y usa directorios de usuario. |
| ImportQueue | Registro persistente por trabajo con el ID de servidor, el origen, decisiones por posición y puntos de reanudación. El renderer coordina metadatos y biblioteca. Main gestiona los procesos y archivos que se añadan en una fase posterior. `buildImportPlan` ya produce IDs en orden, incluidas repeticiones, además de posiciones pendientes y omitidas. |
| PlaylistWriter | Adaptador del renderer sobre el controlador de playlists. Crea un destino nuevo en el servidor fijado al trabajo y guarda su ID antes de llenar la lista. Evaluar `setPlaylistSongs` para aplicar la secuencia completa a ese destino y comprobar con `getPlaylistSongList` si el servidor preservó el orden y las repeticiones. Invalidar caché por servidor al confirmar. |

## Flujo y recuperación

1. **Importar playlist** desde la vista de playlists de escritorio. Mostrar el servidor de destino junto al campo de enlace. El botón **Analizar** inicia la autorización si se necesita.
2. Mostrar título, portada atribuida, enlace al origen y progreso por pistas analizadas. Usar componentes compartidos e i18n de CIEL, con colores y espaciado de CIEL Night. Para listas grandes, reutilizar la tabla virtualizada del renderer.
3. Mostrar una fila por ocurrencia con posición, título, artista, confianza y candidato. Permitir filtrar por confianza, elegir otro candidato, omitir y aportar un archivo autorizado. La primera versión debe pedir revisión de coincidencias probables y dudosas.
4. Previsualizar cuántas pistas se guardarán y cuántas quedarán pendientes u omitidas. **Crear playlist** confirma la secuencia. Una importación parcial guarda el resumen y las decisiones pendientes para revisión posterior.
5. **Pausar** detiene trabajo nuevo y guarda lo ya completado. Las unidades activas pueden terminar en un punto seguro. **Cancelar** aborta lecturas y, cuando exista un proceso externo, lo termina. Si una escritura ya fue enviada, reconciliarla mediante lectura antes de ofrecer otro intento. **Reanudar** usa el último punto confirmado. Tras reiniciar, un trabajo previamente activo vuelve como interrumpido hasta validar su servidor y sus permisos.

Asignar un único ejecutor por trabajo para que dos ventanas no confirmen el mismo destino en paralelo. Paginar las fuentes, limitar concurrencia, reutilizar resultados de búsquedas idénticas y aplicar backoff a lecturas transitorias. Mantener decisiones por posición, incluso cuando la búsqueda se comparte para pistas repetidas. Si una creación queda en estado incierto por pérdida de respuesta, pedir identificar el destino antes de crear otro. Si el destino cambió fuera del trabajo, mostrar el conflicto antes de escribir. Verificar tamaño de petición, orden, duplicados y recuperación con la versión de Navidrome de destino antes de elegir escritura por lotes.

Un Navidrome remoto requiere una carpeta visible para el servidor o un mecanismo de transferencia autorizado y configurado por el usuario. Verificar la indexación y resolver el ID de la canción en el servidor antes de incluirla. Cuando un archivo no se encuentre o el servidor siga sin indexarlo, conservar el estado pendiente. Crear nuevos archivos sin sobrescritura y mantener archivos parciales dentro de un directorio propio del trabajo.

## Acceso a Spotify y evaluación de spotDL

- Para el piloto, validar primero la transferencia de una playlist propia, mediante OAuth Authorization Code con PKCE y un callback de loopback registrado. Solicitar únicamente los permisos de lectura necesarios. Revisar permisos y nivel de acceso de la app antes de distribuir. Un enlace público por sí solo no garantiza acceso a sus pistas. Usar el ID validado para construir peticiones a la API oficial, validar el origen o construir la paginación desde sus parámetros, y respetar `Retry-After`. Seguir los requisitos de atribución y retención de datos. Mantener tokens en main, con almacenamiento protegido cuando esté disponible y sin persistencia en texto plano. [PKCE](https://developer.spotify.com/personal/documentation/web-api/concepts/authorization-code-pkce-flow) · [Redirect URIs](https://developer.spotify.com/personal/documentation/web-api/concepts/redirect_uri) · [Cambios de acceso](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security) · [Política de Spotify](https://developer.spotify.com/policy)
- spotDL busca audio en YouTube a partir de metadatos. Usa FFmpeg y yt-dlp, y recomienda Deno para compatibilidad. Su presencia local no acredita compatibilidad, permiso de descarga o derecho a redistribuir sus dependencias. Validar los términos de cada fuente y las licencias de los binarios concretos antes de habilitar el adaptador o empaquetarlo. Si una modalidad de la herramienta requiere acceso fuera de los mecanismos oficiales o elude restricciones, dejarla fuera. [Documentación de spotDL](https://spotdl.readthedocs.io/en/dev/) · [Instalación y dependencias](https://spotdl.readthedocs.io/en/dev/installation/)
- En el equipo auditado se encontraron spotDL 4.6.0 instalado con uv, FFmpeg n9.1, Deno 2.9.9, yt-dlp 2026.12.06 y Python 3.14.10. El spotDL de uv puede usar un intérprete y dependencias distintos de los que están en PATH. La compatibilidad del conjunto queda pendiente de una prueba específica.
- Al implementar detección, resolver rutas de ejecutables desde ubicaciones conocidas o elegidas por el usuario. Usar `spawn` o `execFile` con argumentos separados, `shell: false`, límites de tiempo y salida, y un entorno acotado. IPC debe exponer operaciones concretas, validar esquema y emisor en main, y trabajar con identificadores de trabajo y destinos aprobados. Evitar canales de ejecución genéricos, credenciales en argumentos y registros que contengan tokens o URLs sensibles. Cualquier instalación futura requiere consentimiento, funciona sin sudo y comprueba procedencia e integridad.

## Continuación y verificaciones

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/shared/playlist-bridge/playlist-bridge.test.mjs
pnpm exec eslint --max-warnings=0 src/shared/playlist-bridge
git diff --check
```

Siguiente fase: prueba de acceso con una app Spotify autorizada y una playlist propia, incluyendo paginación. Conectar solo lectura y revisión visual, luego verificar creación y lectura del resultado en un destino de pruebas de Navidrome. Añadir la persistencia y reconciliación antes de habilitar escrituras parciales. La importación de archivos autorizados y la integración opcional con spotDL vienen después de esas pruebas. M3U, CSV y otras plataformas quedan como posibles entradas futuras del mismo comparador.
