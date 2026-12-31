# Dan Scanner

## Uso

Ejecuta **DanScanner.exe** en la copia del tema que usa Etterna. El ejecutable de consola para Windows x64 inicia `Scan.cmd`, que llama al escáner con Node.js. Conserva la carpeta completa. Si el juego está en otra ubicación y el escáner solicita la caché, arrastra `Cache/cache.db` a la consola y pulsa Enter.

La consola indica el nombre y número del pack actual. Una barra mide el progreso dentro del pack y otra muestra el total de la biblioteca. Ambas cuentan los charts procesados, incluidos los reutilizados, los duplicados y los que presentan errores. El tiempo transcurrido corresponde a la ejecución actual y el tiempo restante estima el final del escaneo completo.

El primer cálculo puede tardar según la cantidad de charts y el procesador. **Ctrl+C** detiene la pasada. Los lotes completos se guardan y el índice anterior sigue disponible. Al abrir de nuevo el escáner se reutilizan los resultados válidos. Para actualizar los packs, deja que Etterna los indexe, cierra el juego, vuelve a escanear y abre Rebirth.

La base de Etterna se abre en modo de solo lectura. La carpeta del escáner necesita permiso de escritura. Los archivos locales están excluidos de Git.

| Archivo | Función |
|---|---|
| `data/mixed-rc.sqlite` | Resultados por ChartKey, huella de las notas, versión y errores. Permite retomar el cálculo. |
| `data/mixed-rc.tsv` | Índice que consulta Rebirth al iniciar. La segunda columna expresa centésimas de DP. |
| `runtime/node.exe` | Copia local opcional de Node.js para Windows. |

Si prefieres indicar la ubicación exacta desde una terminal con Node.js 24 o posterior, usa `node scanner.mjs "D:\Etterna\Cache\cache.db"` desde esta carpeta. También se reconoce la variable `ETTERNA_ROOT`. No hace falta instalar paquetes con npm, abrir Ethan ni ejecutar el overlay de MMA.

## Actualizar el calculador en Windows

Cierra Etterna y el escáner. Desde la carpeta del tema, abre `DanScanner/Update.cmd` con doble clic. Descarga la última versión de la rama main de este repositorio y actualiza únicamente los archivos publicados dentro de DanScanner. Conserva `data`, `runtime`, los archivos adicionales (por ejemplo diagnósticos) y los demás archivos del tema. La configuración del calculador se actualiza con la del repositorio. Si una copia falla, intenta restaurar los archivos modificados.

Para instalar el actualizador por primera vez en una copia antigua, abre PowerShell en la carpeta Themes o en la carpeta del tema y ejecuta:

```powershell
$f = Join-Path $env:TEMP ("DanScanner-Update-" + [guid]::NewGuid() + ".ps1")
try {
    Invoke-WebRequest -UseBasicParsing -ErrorAction Stop "https://raw.githubusercontent.com/JoseMGS3/Rebirth-msd-ranges-mod/main/DanScanner/Update.ps1" -OutFile $f
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File $f -TargetPath (Get-Location).Path
} finally {
    Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue
}
```

Si hay varios temas con DanScanner, el actualizador pide indicar la carpeta exacta. Después abre DanScanner.exe para recalcular. El actualizador no ejecuta el escaneo automáticamente.

## Clasificación

El escáner conserva la ChartKey de Etterna para cada chart 4K a 1.0x. Busca el archivo con STEPFILENAME y el directorio de la canción en la instalación, la raíz de la caché y ETTERNA_ROOT. Si falta el nombre, acepta un único archivo compatible en esa carpeta. Usa el conversor [SM/SSC de MMA](mma/parser/smSscToOsuConverter.js) con [simfile-parser](mma/parser/vendor/simfile-parser/NOTICE.md) y acepta osu!mania 4K directamente. Las LN se procesan con los finales que calcula MMA, incluida su regla de recorte antes de otra pulsación. Vibro conserva su DP numérico.

Antes de evaluar el original, comprueba las columnas de cada fila y cada acorde contra SERIALIZEDNOTEDATA. Si el archivo falta, supera 16 MiB, falla la conversión, difiere el patrón o el original no produce un DP válido, usa las pulsaciones de Etterna como respaldo. Este modo pierde las duraciones de LN. La consola resume cuántos originales y respaldos se exportaron. En SQLite, `origin` indica sm, ssc, osu o cache. La columna `trace` guarda el algoritmo, la proporción de LN, los valores de la mezcla cuando corresponden y el motivo de respaldo.

La versión de MinaCalc de Companella se elige en [config.json](config.json). Para igualar el overlay usa su ajuste **Companella Etterna Version**. El valor inicial es 0.74.0. Se admiten también 0.72.3 y 0.75.0. El primer escaneo de esta versión y cada cambio de ese ajuste recalculan los ratings automáticamente. Los siguientes reutilizan los resultados si coinciden los datos de Etterna, la dificultad y el contenido del original. No hace falta borrar los archivos de datos. El encabezado TSV v1 se mantiene por compatibilidad con Rebirth.

Las carpetas y las insignias siguen la parte entera del DP numérico de Mixed. Esta convención difiere del redondeo al Dan más cercano que puede mostrar MMA. Los cinco niveles de insignia dividen cada intervalo en tramos de 0.20 DP, desde doble menos hasta doble más.

| DP | Carpeta |
|---|---|
| Menor de 1.00 | Below 1st Dan |
| 1.00–1.99 | 1st Dan |
| 2.00–2.99 | 2nd Dan |
| 10.00–10.99 | 10th Dan |
| 11.00–11.99 | Alpha |
| 12.00–12.99 | Beta |
| 13.00–20.99 | Gamma, Delta, Epsilon, Zeta, Eta, Theta, Iota y Kappa, en intervalos de un punto |
| Sin DP válido | Unrated |

Se conserva cada aparición en su pack original. Dos copias con la misma clave y los mismos datos de entrada comparten cálculo. Una clave con datos contradictorios queda sin clasificar. La insignia existe para niveles del 1 al 20. Los charts con DP fuera de ese rango conservan el valor numérico. Si no hay índice o el chart no está calculado, se mantiene la distribución original del panel.

## Componentes

- [ManiaMapAnalyser 3.0.3](https://github.com/LeoBlackMT/osumania_map_analyser/tree/cd8b1813caf44d69742c322ff52b3a33732c7288), de Leo_Black. Se incluyen los módulos requeridos por Mixed y sus dependencias. La carga de Companella usa el runtime WebAssembly incluido, descomprimido en memoria. La corrección de mapas largos usa MinaCalc 0.72.3. No se ejecutan el overlay ni su telemetría.
- El motor incluye componentes de [Etterna](https://github.com/etternagame/etterna), [Companella](https://github.com/Leinadix/companella), [ONNX Runtime](https://github.com/microsoft/onnxruntime), [Interlude](https://github.com/YAVSRG/YAVSRG), [Sunny Rework](https://github.com/sunnyxxy/Star-Rating-Rebirth), [Daniel](https://github.com/TheBagelOfMan/Daniel) y [XDC1](https://github.com/TheBagelOfMan/xdc1). Los módulos internos de Mixed no añaden otros modos a la rueda.
- Las 100 insignias de [mania-hub](https://github.com/aleju03/mania-hub) provienen de [Ethan](https://github.com/JoseMGS3/Ethan/tree/0cc145230a614ba83f0dd6e0d374d34a1f4bfa28/src/nomenclatures/images). Se empaquetaron en una hoja de 10 × 10 celdas PNG. Consulta los [avisos de licencia](licenses/).
- La descarga opcional de Node.js usa el [binario oficial y la suma de verificación de v24.24.0](https://nodejs.org/en/blog/release/v24.24.0). Si falla, instala Node.js 24 o posterior y abre el escáner de nuevo.

## Pruebas y compilación

Desde la raíz del tema, `node --test DanScanner/tests/scanner.test.mjs` usa una caché SQLite de prueba y ejecuta Mixed. Con Lua 5.3 o 5.4, `lua DanScanner/tests/ranges.lua` prueba las carpetas, la selección y la distribución con actores simulados. En Linux x86-64 con GCC y GNU binutils que admita i386pep, `sh DanScanner/launcher/build.sh` reconstruye el lanzador desde su código fuente.

## Avisos de notas largas

El escáner elimina comentarios de los bloques de notas antes de calcular el tiempo y la huella del archivo. Los números de compás en comentarios no generan notas. Al finalizar, la consola resume los charts con avisos registrados. En la columna `trace` de SQLite, `holdIssues` cuenta finales sin inicio (`orphanEnds`), inicios superpuestos (`overlappingStarts`) y notas sin cierre (`unclosed`). El campo `origin` indica si se usó el original o el respaldo. Los resultados reutilizados de versiones anteriores pueden carecer de este diagnóstico.
