# Bible Conect

PWA minimalista de estudio bíblico en español, diseñada primero para lectura con una sola mano en teléfono Android (`360px–412px`) y con vista paralela ampliada en escritorio.

Construida sobre el motor de arcos WebGL y el índice eficiente de 344.799 referencias cruzadas de **[trekhleb/bible-cross-references](https://github.com/trekhleb/bible-cross-references)** (Licencia MIT).

---

## Características principales

- **Estética editorial de libro:** modo **Papel claro** (`#FAF8F4`) por defecto y **Grafito cálido** (`#161412`), tipografía serif (`Newsreader`), líneas finas y cero ruido visual.
- **Reina-Valera 1909 normalizada (dominio público):** script reproducible (`scripts/prepare-rv1909.ts`) que actualiza únicamente tildes arcaicas (`á`, `é`, `ó`, `fué`, `fuí`, `dió`, `vió`, `ví`, `fé`, `tí`) sin alterar vocabulario ni acentos diacríticos vigentes (`él`, `tú`, `mí`, `sí`, `sé`, `dé`, `té`, `más`, `aún`).
- **344.799 referencias cruzadas 100% offline:** vistas sincronizadas de **Hilos** y **Arcos** con filtro de relevancia táctil en móvil y precarga automática mediante Service Worker.
- **Sección «Original» (Hebreo / Griego):** detección automática AT (`dir="rtl"`, *niqqud* a `25px` / `line-height: 2.0`) vs. NT (`dir="ltr"`), arquitectura desacoplada (`OriginalTextProvider`), resaltado instantáneo de palabras que comparten raíz (*shoresh* o lema griego) y ficha léxica en Bottom Sheet.
- **Compañero de estudio BYOK (Gemini):** clave API y modelo editables guardados únicamente en `localStorage` (jamás en el código ni en el bundle), caché offline en `IndexedDB`, ficha estructurada **«Explicar vínculo»** y diálogo con 3 modos (`Más simple`, `Mirar el contexto` con `±2–3` versículos vecinos, `Ayúdame a verlo`).
- **Notas y Glosario sin backend:** notas personales, hilos guardados y respaldo/sincronización manual mediante exportación e importación en **JSON** y **Markdown**.

---

## Puesta en marcha

Requisitos: **Node.js >= 24**.

```bash
npm install
```

### Preparar el texto RV1909 normalizado
Coloca tu archivo local de Reina-Valera 1909 (dominio público) en `data-local/SpaRV.json` (carpeta ignorada por Git) y ejecuta:

```bash
npm run data:rv1909
```

Para construir todos los datasets (referencias cruzadas OpenBible, lemas STEPBible y traducciones):

```bash
npm run data:build
```

### Desarrollo, pruebas y compilación

```bash
npm run dev        # Servidor de desarrollo
npm test           # Pruebas unitarias (Vitest)
npm run build      # Compilación de datasets, TypeScript y bundle PWA
npm run preview    # Vista previa de producción con Service Worker offline
```

---

## Créditos y licencias

Este proyecto es una obra derivada y agradece explícitamente a sus proyectos y fuentes base:

- **Código base y motor de visualización:** [trekhleb/bible-cross-references](https://github.com/trekhleb/bible-cross-references) — Copyright (c) 2026 Oleksii Trekhleb, bajo **Licencia MIT** (conservada intacta en [LICENSE](./LICENSE)).
- **Referencias cruzadas (344.799 vínculos):** [OpenBible.info](https://www.openbible.info/labs/cross-references/), bajo licencia **CC BY 4.0** (re-indexadas a numeración KJV).
- **Lemas en hebreo y griego:** [STEPBible.org](https://www.STEPBible.org) (TAHOT, TAGNT, TBESH, TBESG, Tyndale House, Cambridge), bajo licencia **CC BY 4.0**.
- **Texto bíblico por defecto:** **Reina-Valera 1909** (Dominio público), con normalización ortográfica conservadora.
- **Respaldo opcional en español:** **Versión Biblia Libre (VBL)** © 2018–2020 Jonathan Gallagher y Shelly Barrios de Avila, bajo licencia **CC BY-SA 4.0**.
- **Reina-Valera 1960:** no se incrusta texto con derechos de autor; solo se ofrece un enlace externo discreto para consultar el pasaje en línea (BibleGateway).
