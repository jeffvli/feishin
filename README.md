<div align="center">

<img src="assets/icons/icon.png" alt="CIEL Manas Music" width="108" />



# CIEL Manas Music

**Tu música. Tu espacio. Tu experiencia.**

Un reproductor musical de escritorio, de código abierto, con una experiencia visual renovada y diseñado para conectar con tu propia biblioteca musical.

[![Estado](https://img.shields.io/badge/estado-en%20desarrollo-22B8CF?style=for-the-badge)](https://github.com/codelewix/CIEL-Manas-Music)

[![Licencia](https://img.shields.io/badge/licencia-GPL--3.0-6C63FF?style=for-the-badge)](LICENSE)
[![Linux](https://img.shields.io/badge/Linux-111827?style=for-the-badge&logo=linux&logoColor=white)](#instalación-y-desarrollo)




</div>

---

## Descripción

**CIEL Manas Music** es un fork independiente de [Feishin](https://github.com/jeffvli/feishin), enfocado en una interfaz más inmersiva, navegación clara y personalización visual de la experiencia musical.

No es una plataforma de streaming ni incluye un catálogo de canciones. Para reproducir música necesitas tu biblioteca y un servidor compatible, como Navidrome, Jellyfin o uno basado en OpenSubsonic.

> [!IMPORTANT]
> **Proyecto en desarrollo.** La interfaz CIEL Night y el carrusel panorámico ya tienen avances funcionales. La persistencia completa de banners tras reiniciar Electron y el empaquetado final aún requieren validación. No se anuncia una versión estable.

## Galería

### Vista principal

<img src="media/ciel/inicio.png" alt="Inicio de CIEL Manas Music con el carrusel de álbumes destacados" width="100%" />

<table>
<tr>
<td width="50%" align="center"><strong>Biblioteca y navegación</strong><br/><img src="media/ciel/biblioteca.png" alt="Biblioteca de canciones con filtros de búsqueda" width="100%" /></td>
<td width="50%" align="center"><strong>Reproductor a pantalla completa</strong><br/><img src="media/ciel/reproductor.png" alt="Reproductor a pantalla completa con letras sincronizadas" width="100%" /></td>
</tr>
<tr>
<td align="center"><strong>Álbumes y banners</strong><br/><img src="media/ciel/albumes.png" alt="Diálogo para personalizar la portada panorámica de un álbum" width="100%" /></td>
<td align="center"><strong>Configuración y tema</strong><br/><img src="media/ciel/configuracion.png" alt="Configuración del tema CIEL Night" width="100%" /></td>
</tr>
</table>

### Listas de reproducción

<img src="media/ciel/playlist.png" alt="Detalle de una lista de reproducción con su portada y canciones" width="100%" />

### Géneros, letras y perfil

<table>
<tr>
<td width="50%" align="center"><strong>Géneros en Inicio</strong><br/><img src="media/ciel/generos-inicio.png" alt="Tarjetas de géneros en Inicio con un botón de reproducción aleatoria por género" width="100%" /></td>
<td width="50%" align="center"><strong>Géneros en la biblioteca</strong><br/><img src="media/ciel/generos-biblioteca.png" alt="Vista de cuadrícula de géneros con fondos de distintos colores" width="100%" /></td>
</tr>
<tr>
<td align="center"><strong>Buscar letras</strong><br/><img src="media/ciel/buscar-letras.png" alt="Diálogo Buscar letras con resultados y botones visibles sobre el reproductor a pantalla completa" width="100%" /></td>
<td align="center"><strong>Foto de perfil</strong><br/><img src="media/ciel/foto-perfil.png" alt="Diálogo Perfil con la vista previa del avatar y el botón Cambiar foto" width="100%" /></td>
</tr>
</table>

## Características

### Personalizaciones de CIEL

| Función | Descripción | Estado |
| :--- | :--- | :--- |
| **CIEL Night** | Paleta azul nocturno con acentos cian y navegación visual renovada. | Implementada |
| **Carrusel destacado** | Presentación panorámica de álbumes, navegación manual y avance automático cada seis segundos. | Implementada |
| **Banners por álbum** | Imagen panorámica predeterminada del servidor y opciones de personalización individual y global. | Implementada; persistencia por validar |
| **Prioridad visual** | La imagen específica del álbum tiene prioridad frente a la imagen global. | Implementada |
| **Interfaz de escritorio** | Ajustes visuales en barra superior, barra lateral, controles y vista de reproducción. | En evolución |

### Capacidades heredadas de Feishin

| Área | Capacidades disponibles en la base del proyecto |
| :--- | :--- |
| **Reproducción** | Motores MPV y web. |
| **Servidores** | Navidrome, Jellyfin y servidores compatibles con OpenSubsonic. |
| **Biblioteca** | Exploración de artistas, álbumes, canciones y listas de reproducción. |
| **Letras** | Letras sincronizadas y no sincronizadas, según disponibilidad. |
| **Listas inteligentes** | Integración con Navidrome. |
| **Scrobbling** | Registro de reproducciones cuando el servidor lo admite. |

> [!NOTE]
> Estas capacidades provienen de Feishin. Su comportamiento concreto depende del servidor, del motor de reproducción y de la configuración del usuario.

## Tecnologías

<div align="center">

![Electron](https://img.shields.io/badge/Electron-20232A?style=flat-square&logo=electron&logoColor=9FEAF9)
![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-F69220?style=flat-square&logo=pnpm&logoColor=white)
![Mantine](https://img.shields.io/badge/Mantine-339AF0?style=flat-square)
![MPV](https://img.shields.io/badge/MPV-691F69?style=flat-square)

</div>

| Componente | Uso |
| :--- | :--- |
| **Electron + electron-vite** | Aplicación de escritorio y entorno de compilación. |
| **React + TypeScript** | Interfaz y lógica de presentación. |
| **Mantine** | Componentes de interfaz. |
| **MPV / Web Player** | Motores de reproducción disponibles. |
| **pnpm** | Gestión de dependencias y scripts. |

## Compatibilidad

| Plataforma | Situación |
| :--- | :--- |
| **Linux** | Plataforma principal de desarrollo y pruebas de CIEL. |
| **Windows** | El proyecto base incluye scripts de empaquetado; compilación de CIEL pendiente de validar. |
| **macOS** | El proyecto base incluye scripts de empaquetado; compilación de CIEL pendiente de validar. |

**Servidores compatibles en la base Feishin:** [Navidrome](https://www.navidrome.org/), [Jellyfin](https://jellyfin.org/) y servicios que implementen [OpenSubsonic](https://opensubsonic.netlify.app/).

## Instalación y desarrollo

### Requisitos

- Git, Node.js y **pnpm** compatibles con el proyecto (el repositorio declara `pnpm@11.5.2`).
- Dependencias necesarias para Electron en tu sistema.
- **MPV**, si deseas utilizar ese motor.
- Un servidor musical compatible y tus propias credenciales para escuchar tu biblioteca.

### Obtener el código

```bash
git clone --branch ciel-manas-music https://github.com/codelewix/CIEL-Manas-Music.git
cd CIEL-Manas-Music
pnpm install
```

### Ejecutar en desarrollo

```bash
pnpm run dev
```

### Validar y compilar

```bash
pnpm run typecheck
pnpm run lint
pnpm run build
```

### Empaquetar localmente

```bash
# Linux
pnpm run package:linux

# Windows
pnpm run package:win

# macOS
pnpm run package:mac
```

> [!WARNING]
> Estos comandos existen en `package.json`, pero **no garantizan un instalador funcional en todos los sistemas**. El empaquetado de CIEL debe probarse antes de distribuir versiones.

<details>
<summary><strong>Más comandos para desarrolladores</strong></summary>

| Comando | Propósito |
| :--- | :--- |
| `pnpm run dev:watch` | Desarrollo con vigilancia de cambios. |
| `pnpm run build:electron` | Compilar aplicación Electron. |
| `pnpm run build:web` | Compilar interfaz web. |
| `pnpm run build:remote` | Compilar variante remota. |
| `pnpm run typecheck` | Comprobar tipos TypeScript. |
| `pnpm run lint` | Ejecutar comprobaciones de código y estilos. |
| `pnpm run package:dev` | Generar paquete de desarrollo sin instalador final. |

</details>

## Configuración inicial

1. Inicia CIEL Manas Music.
2. Selecciona el motor de reproducción disponible y configura MPV si corresponde.
3. Abre la administración de servidores y añade tu instancia de Navidrome, Jellyfin u OpenSubsonic.
4. Introduce la URL completa de tu servidor, por ejemplo `http://127.0.0.1:4533` si Navidrome se ejecuta en tu equipo.
5. Accede a tu biblioteca y personaliza la interfaz.

> [!CAUTION]
> No publiques contraseñas, tokens, direcciones privadas accesibles desde Internet, archivos `.env` ni capturas que muestren credenciales.

## Hoja de ruta

- [x] Crear identidad propia de CIEL Manas Music.
- [x] Integrar el tema **CIEL Night**.
- [x] Renovar la navegación y la apariencia del reproductor.
- [x] Incorporar carrusel panorámico con navegación manual y avance automático.
- [x] Implementar selección de banners por álbum con prioridad frente al banner global.
- [x] Verificar visualmente el carrusel panorámico.
- [ ] Confirmar persistencia de banners tras recarga y reinicio de Electron.
- [ ] Completar auditoría visual y pruebas de empaquetado Linux.
- [x] Añadir capturas de la interfaz al README.
- [ ] Publicar una primera versión de prueba.
- [ ] Explorar **CIEL DJ**, un locutor musical personalizado (idea futura, no implementada).

## Preguntas frecuentes

<details>
<summary><strong>¿CIEL Manas Music incluye canciones?</strong></summary>

No. Es un reproductor para conectar con tu biblioteca musical. Necesitas un servidor compatible y contenido al que tengas derecho de acceso.

</details>

<details>
<summary><strong>¿Necesito Navidrome obligatoriamente?</strong></summary>

No. La base Feishin también permite trabajar con Jellyfin y servidores compatibles con OpenSubsonic. Algunas funciones pueden variar entre servidores.

</details>

<details>
<summary><strong>¿Es una versión oficial de Feishin?</strong></summary>

No. CIEL Manas Music es un fork independiente con modificaciones visuales propias. No está afiliado oficialmente al equipo de Feishin.

</details>

<details>
<summary><strong>¿Dónde puedo reportar un problema de CIEL?</strong></summary>

En [Issues de CIEL Manas Music](https://github.com/codelewix/CIEL-Manas-Music/issues). Para problemas específicos del fork, no utilices el rastreador del proyecto original.

</details>

## Contribuciones

Las propuestas, reportes y mejoras pueden compartirse mediante [Issues](https://github.com/codelewix/CIEL-Manas-Music/issues) y pull requests en este repositorio.

Antes de enviar cambios, procura ejecutar `pnpm run lint` y `pnpm run build`, e indica el sistema operativo y los pasos para reproducir cualquier error.

## Créditos y licencia

**CIEL Manas Music** es un fork de **[Feishin](https://github.com/jeffvli/feishin)**, desarrollado por **[Jeff Vli](https://github.com/jeffvli)** y colaboradores. Feishin, a su vez, es una reescritura de **[Sonixd](https://github.com/jeffvli/sonixd)**.

Las personalizaciones de CIEL comenzaron en 2026. El proyecto reconoce y conserva las atribuciones correspondientes a su base original.

Distribuido bajo la **GNU General Public License v3.0 (GPL-3.0)**. Consulta el archivo [LICENSE](LICENSE) para conocer los términos y las obligaciones de redistribución.

---

<div align="center">

**CIEL Manas Music**

*Tu música. Tu espacio. Tu experiencia.*

[Repositorio](https://github.com/codelewix/CIEL-Manas-Music) · [Reportar un problema](https://github.com/codelewix/CIEL-Manas-Music/issues) · [Feishin](https://github.com/jeffvli/feishin)

</div>