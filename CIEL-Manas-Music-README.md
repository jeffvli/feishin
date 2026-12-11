# CIEL Manas Music

**Tu música, tu espacio, tu experiencia.**

CIEL Manas Music es un reproductor musical de escritorio de código
abierto basado en [Feishin](https://github.com/jeffvli/feishin). Es un
fork independiente que busca una experiencia moderna, inmersiva y
personalizable.

[![Licencia
GPL-3.0](https://img.shields.io/badge/licencia-GPL--3.0-blue)](./LICENSE)
![Estado en
desarrollo](https://img.shields.io/badge/estado-en%20desarrollo-4C9DCB)
![Linux](https://img.shields.io/badge/plataforma%20principal-Linux-15283D)

> **Estado:** en desarrollo. El carrusel panorámico ya se verificó visualmente;
> quedan pendientes pruebas completas de persistencia tras reiniciar Electron y
> validación de empaquetado antes de publicar una versión estable.

## Características

### Identidad CIEL

-   **CIEL Night:** interfaz azul nocturno con acentos cian y selección
    de navegación accesible.
-   **Carrusel destacado:** álbumes con avance automático cada seis
    segundos y navegación manual.
-   **Banners por álbum:** portada panorámica predeterminada desde Navidrome,
    imagen personalizada por álbum y opción explícita de imagen global.
    La personalización individual tiene prioridad sobre la global.
-   **Reproductor de escritorio:** mejoras visuales en controles, barra
    superior y pantalla completa.

### Funciones heredadas de Feishin

-   Motores de reproducción MPV y web.
-   Compatibilidad con servidores Navidrome, Jellyfin y OpenSubsonic,
    según la implementación del proyecto original.
-   Biblioteca de canciones, álbumes, artistas y listas de reproducción.
-   Letras sincronizadas y no sincronizadas.
-   Listas inteligentes con Navidrome y registro de reproducciones
    cuando el servidor lo admite.

CIEL Manas Music no incluye música ni es un servicio de streaming.
Necesitas tu propia biblioteca o un servidor compatible.

## Capturas

Las capturas oficiales de CIEL se incorporarán cuando termine la
validación visual. No se presentan imágenes de Feishin como si fueran de
CIEL.

## Desarrollo local

**Requisitos:** Linux (entorno de desarrollo actual), Node.js y pnpm
compatibles con el proyecto, dependencias del motor de reproducción
elegido y, para usar una biblioteca remota, un servidor musical
compatible.

``` bash
# Cuando la rama esté publicada en GitHub:
git clone --branch ciel-manas-music https://github.com/codelewix/CIEL-Manas-Music.git
cd CIEL-Manas-Music
pnpm install
pnpm run dev
```

La rama `ciel-manas-music` aún debe publicarse. Mientras tanto, quienes
ya tengan el proyecto local pueden ejecutar `pnpm install` y
`pnpm run dev` en su carpeta.

Para validar el código:

``` bash
pnpm run lint
pnpm run build
```

Los scripts adicionales de compilación y empaquetado están definidos en
`package.json`. Todavía no se anuncia un instalador estable.

## Configuración

En la aplicación, selecciona el motor de reproducción y agrega tu
servidor desde la administración de servidores. Usa la URL y las
credenciales de tu propia instancia de Navidrome u otro servidor
compatible.

**Privacidad:** no publiques contraseñas, tokens, direcciones internas,
archivos `.env` ni capturas con datos sensibles.

## Hoja de ruta

-   [x] Tema CIEL Night y nueva identidad visual.
-   [x] Barra lateral con selección activa renovada.
-   [x] Carrusel automático cada seis segundos.
-   [x] Corregir el renderizado panorámico por álbum y comprobarlo visualmente.
-   [ ] Verificar persistencia de banners tras recarga y reinicio de Electron.
-   [ ] Completar pruebas visuales y de empaquetado Linux.
-   [ ] Publicar primera versión de prueba.
-   [ ] Explorar **CIEL DJ**, un locutor musical personalizado. *Idea
    futura; no implementada.*

## Colaborar

El desarrollo de CIEL se realiza en la rama `ciel-manas-music` del
repositorio
[codelewix/CIEL-Manas-Music](https://github.com/codelewix/CIEL-Manas-Music).

Para incidencias de esta personalización, utiliza [los issues del
fork](https://github.com/codelewix/CIEL-Manas-Music/issues), no los del
proyecto original.

## Créditos

**CIEL Manas Music es un fork independiente de
[Feishin](https://github.com/jeffvli/feishin)**, creado por [Jeff
Vli](https://github.com/jeffvli) y sus colaboradores. Feishin es una
reescritura de [Sonixd](https://github.com/jeffvli/sonixd).

Las modificaciones propias de CIEL comenzaron en **2026**. Este proyecto
no es una versión oficial de Feishin ni está afiliado a sus
desarrolladores.

## Licencia

El proyecto conserva la licencia **GNU General Public License v3.0
(GPL-3.0)**. Consulta [LICENSE](./LICENSE). Se deben mantener los avisos
de copyright, atribuciones y demás obligaciones aplicables al
redistribuir el software modificado.
