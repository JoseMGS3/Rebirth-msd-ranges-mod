# Rebirth-msd-ranges-mod

## Dan Ranges · MMA Mixed

Esta versión añade un modo de ordenamiento para charts 4K. El escáner calcula el DP a **1.0x** y Rebirth muestra la insignia al lado del MSD y la precisión. Los controles del charter y los modos MSD se conservan.

1. Coloca el tema completo en `Etterna/Themes/Rebirth-msd-ranges-mod/`. Si ya lo tienes instalado, actualiza esa copia. Conserva tus archivos y ajustes locales.
2. Abre Etterna una vez para que detecte tus packs y luego ciérralo.
3. Dentro del tema, abre **`DanScanner/DanScanner.exe`** en Windows x64. Espera a que escriba el índice. La ventana muestra progreso, resultados reutilizados, errores y tiempo restante.
4. Abre el mod. En la selección de música pulsa **↑ ↓ ↑ ↓** y elige **Sort by Dan Ranges**.

El lanzador usa Node.js 24 o posterior. Si hace falta, descarga una copia portable para Windows x64 de nodejs.org, verifica su SHA-256 y la guarda solo en la carpeta del escáner. El cálculo se realiza en tu equipo. Con Node ya disponible puedes ejecutar directamente `node DanScanner/scanner.mjs` desde la raíz del tema.

El primer escaneo tras la actualización recalcula los ratings. El escáner usa las notas largas de los archivos originales y recurre a la caché de Etterna si no puede validarlos. La versión de MinaCalc para Companella se configura en `DanScanner/config.json`.

Hay más detalles sobre los [rangos, la base local y la actualización de charts](DanScanner/README.md).
