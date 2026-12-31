[CmdletBinding()]
param([string]$TargetPath = (Get-Location).Path)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# Accept a DanScanner directory, its parent theme or a Themes directory.
function Resolve-ScannerFolder([string]$Path) {
    $root = (Resolve-Path -LiteralPath $Path).Path
    if (Test-Path -LiteralPath (Join-Path $root 'scanner.mjs') -PathType Leaf) {
        return $root
    }
    $direct = Join-Path $root 'DanScanner'
    if (Test-Path -LiteralPath (Join-Path $direct 'scanner.mjs') -PathType Leaf) {
        return $direct
    }
    $matches = @(Get-ChildItem -LiteralPath $root -Directory | ForEach-Object {
        $candidate = Join-Path $_.FullName 'DanScanner'
        if (Test-Path -LiteralPath (Join-Path $candidate 'scanner.mjs') -PathType Leaf) {
            $candidate
        }
    })
    if ($matches.Count -eq 1) { return $matches[0] }
    if ($matches.Count -gt 1) {
        throw ("Hay varios temas con DanScanner. Ejecuta desde la carpeta del tema exacto:" + [Environment]::NewLine + ($matches -join [Environment]::NewLine))
    }
    throw 'No se encontro DanScanner. Ejecuta el comando desde Themes, el tema o DanScanner.'
}

$dest = Resolve-ScannerFolder $TargetPath
if (Get-Process -Name 'DanScanner' -ErrorAction SilentlyContinue) {
    throw 'Cierra DanScanner antes de actualizar.'
}
Write-Host "Actualizando: $dest"
$work = Join-Path ([IO.Path]::GetTempPath()) ('DanUpdater-' + [Guid]::NewGuid().ToString('N').Substring(0,12))
$zip = Join-Path $work 'repo.zip'
$expanded = Join-Path $work 'unpack'
$backup = Join-Path $work 'backup'
$changes = New-Object 'System.Collections.Generic.List[object]'
$keepBackup = $false

try {
    New-Item -ItemType Directory -Path $work | Out-Null
    # Windows PowerShell 5.1 may need TLS 1.2 to connect to GitHub.
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/JoseMGS3/Rebirth-msd-ranges-mod/archive/refs/heads/main.zip' -OutFile $zip
    Expand-Archive -LiteralPath $zip -DestinationPath $expanded
    $sources = @(Get-ChildItem -LiteralPath $expanded -Directory | ForEach-Object {
        $candidate = Join-Path $_.FullName 'DanScanner'
        if (Test-Path -LiteralPath $candidate -PathType Container) { $candidate }
    })
    if ($sources.Count -ne 1) { throw 'La descarga no contiene una carpeta DanScanner unica.' }
    $source = $sources[0]
    $required = @('scanner.mjs','mixed-rc.mjs','config.json','Scan.cmd','DanScanner.exe','mma')
    foreach ($name in $required) {
        if (-not (Test-Path -LiteralPath (Join-Path $source $name))) {
            throw "Descarga incompleta: falta $name. No se ha modificado el calculador."
        }
    }
    $newConfig = Get-Content -LiteralPath (Join-Path $source 'config.json') -Raw | ConvertFrom-Json
    if (-not $newConfig.companellaEtternaVersion) { throw 'Configuracion de la descarga invalida.' }

    # Back up changed paths before overwriting. Never mirror or delete local data.
    foreach ($item in @(Get-ChildItem -LiteralPath $source -File -Recurse -Force)) {
        $relative = $item.FullName.Substring($source.Length + 1)
        if ($relative -match '^(data|runtime|\.git)([\\/]|$)') { continue }
        $target = Join-Path $dest $relative
        $existed = Test-Path -LiteralPath $target
        $saved = Join-Path $backup $relative
        if ($existed) {
            if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw "Conflicto con carpeta local: $target" }
            if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash) { continue }
            New-Item -ItemType Directory -Path (Split-Path -Parent $saved) -Force | Out-Null
            Copy-Item -LiteralPath $target -Destination $saved -Force
        }
        New-Item -ItemType Directory -Path (Split-Path -Parent $target) -Force | Out-Null
        $changes.Add([pscustomobject]@{ Target = $target; Saved = $saved; Existed = $existed })
        Copy-Item -LiteralPath $item.FullName -Destination $target -Force
        if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash) {
            throw "No se pudo verificar: $target"
        }
    }
    Write-Host "Actualizacion completa. Archivos actualizados: $($changes.Count)."
    Write-Host "Companella Etterna Version: $($newConfig.companellaEtternaVersion)"
    Write-Host 'Los datos y el runtime local se conservaron. Abre DanScanner.exe para recalcular.'
} catch {
    $reason = $_
    for ($i = $changes.Count - 1; $i -ge 0; $i--) {
        $change = $changes[$i]
        try {
            if ($change.Existed) { Copy-Item -LiteralPath $change.Saved -Destination $change.Target -Force }
            elseif (Test-Path -LiteralPath $change.Target -PathType Leaf) { Remove-Item -LiteralPath $change.Target -Force }
        } catch {
            $keepBackup = $true
            Write-Warning "No se pudo restaurar $($change.Target): $_"
        }
    }
    if ($keepBackup) { Write-Warning "Copia de respaldo disponible en $backup" }
    throw $reason
} finally {
    if (-not $keepBackup -and (Test-Path -LiteralPath $work)) {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}
