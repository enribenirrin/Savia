$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root
$port = 8080

$python = $null
$prefix = @()
$bundled = 'C:\Users\enriq\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'

if (Test-Path -LiteralPath $bundled) {
    $python = $bundled
} elseif (Get-Command py.exe -ErrorAction SilentlyContinue) {
    $python = (Get-Command py.exe).Source
    $prefix = @('-3')
} elseif (Get-Command python.exe -ErrorAction SilentlyContinue) {
    $python = (Get-Command python.exe).Source
}

if (-not $python) {
    Write-Host 'No encuentro Python en este equipo.' -ForegroundColor Red
    Write-Host 'Instala Python 3 desde python.org o usa la opcion de publicar la app en Netlify.'
    Read-Host 'Pulsa Enter para cerrar'
    exit 1
}

function Test-PortFree {
    param([int]$Port)
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $Port)
        $listener.Start()
        $listener.Stop()
        return $true
    } catch {
        return $false
    }
}

while ($port -lt 8095 -and -not (Test-PortFree $port)) {
    $port++
}

if ($port -ge 8095) {
    Write-Host 'No hay un puerto libre entre 8080 y 8094.' -ForegroundColor Red
    Read-Host 'Pulsa Enter para cerrar'
    exit 1
}

$ip = $null
try {
    $raw = (& ipconfig) -join "`n"
    $found = [regex]::Matches($raw, '(?<![\d.])((?:192\.168|10\.|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3})(?![\d.])')
    $ips = @($found | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
    if ($ips.Count -gt 0) {
        $ip = $ips[0]
    }
} catch {
    $ip = $null
}

$url = if ($ip) { "http://${ip}:${port}" } else { "http://TU-IP-LOCAL:${port}" }

Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  SAVIA EN TU MOVIL' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
Write-Host ''
Write-Host '  1. Conecta el movil a la MISMA Wi-Fi que este ordenador.'
Write-Host '  2. Abre esta direccion en el navegador del movil:'
Write-Host ''
Write-Host "        $url" -ForegroundColor Yellow
Write-Host ''
Write-Host '  3. Si Windows pregunta, permite el acceso a Python en redes privadas.'
Write-Host ''
Write-Host '  Consejo: usa solo una Wi-Fi de confianza. Mientras el servidor'
Write-Host '  esta abierto, cualquier dispositivo de la red que conozca la'
Write-Host '  direccion puede ver la aplicacion (no tus datos guardados).'
Write-Host ''
Write-Host '  Para parar el servidor: pulsa Ctrl+C o cierra esta ventana.'
Write-Host '============================================================' -ForegroundColor Green
Write-Host ''
Write-Host 'Iniciando servidor...'
Write-Host ''

$pythonArgs = $prefix + @('-m', 'http.server', "$port", '--bind', '0.0.0.0')
& $python @pythonArgs

Write-Host ''
Write-Host 'El servidor se ha detenido.'
