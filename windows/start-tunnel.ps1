$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $ProjectRoot

function Get-AsthenSetting {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$DefaultValue
    )

    $environmentValue = [Environment]::GetEnvironmentVariable($Name)
    if (-not [string]::IsNullOrWhiteSpace($environmentValue)) {
        return $environmentValue.Trim()
    }

    $envFile = Join-Path $ProjectRoot '.env'
    $foundValue = $null
    if (Test-Path -LiteralPath $envFile -PathType Leaf) {
        $pattern = '^\s*(?:export\s+)?' + [regex]::Escape($Name) + '\s*=\s*(.*?)\s*$'
        foreach ($line in [System.IO.File]::ReadAllLines($envFile)) {
            if ($line -match $pattern) {
                $candidate = $Matches[1].Trim()
                $doubleQuoted = $candidate.Length -ge 2 -and $candidate.StartsWith('"') -and $candidate.EndsWith('"')
                $singleQuoted = $candidate.Length -ge 2 -and $candidate.StartsWith("'") -and $candidate.EndsWith("'")
                if ($doubleQuoted -or $singleQuoted) {
                    $candidate = $candidate.Substring(1, $candidate.Length - 2)
                }
                elseif ($candidate -match '^(.*?)\s+#') {
                    $candidate = $Matches[1].Trim()
                }
                $foundValue = $candidate
            }
        }
    }

    if ([string]::IsNullOrWhiteSpace($foundValue)) {
        return $DefaultValue
    }
    return $foundValue
}

$portText = Get-AsthenSetting -Name 'DKB_PORT' -DefaultValue '8787'
if ($portText -notmatch '^\d+$' -or [int]$portText -lt 1 -or [int]$portText -gt 65535) {
    Write-Host '[API_INDISPONIVEL] DKB_PORT no .env precisa ser um número entre 1 e 65535.'
    exit 11
}
$Port = [int]$portText
$healthUrl = 'http://127.0.0.1:' + $Port + '/healthz'

$dataDirectoryValue = Get-AsthenSetting -Name 'ASTHEN_DATA_DIR' -DefaultValue 'data'
if ([System.IO.Path]::IsPathRooted($dataDirectoryValue)) {
    $dataDirectory = [System.IO.Path]::GetFullPath($dataDirectoryValue)
}
else {
    $dataDirectory = [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot $dataDirectoryValue))
}
$pidFile = Join-Path $dataDirectory 'asthen.pid'

# Reuse the bot's existing PID lock and reject stale locks or unrelated processes.
$botRunning = $false
try {
    if (Test-Path -LiteralPath $pidFile -PathType Leaf) {
        $lock = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
        $botPid = [int]$lock.pid
        $lockStartedAt = [DateTimeOffset]::Parse([string]$lock.startedAt).UtcDateTime
        if ($botPid -gt 0) {
            $botProcess = Get-Process -Id $botPid -ErrorAction Stop
            if ($botProcess.ProcessName -ieq 'node' -and $botProcess.StartTime.ToUniversalTime() -le $lockStartedAt.AddSeconds(3)) {
                $processInfo = Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = ' + $botPid) -ErrorAction Stop
                if ($processInfo -and $processInfo.Name -ieq 'node.exe' -and $processInfo.CommandLine -match '(?i)(?:^|[\s"/\\])src[/\\]index\.js(?:$|[\s"/\\])') {
                    $botRunning = $true
                }
            }
        }
    }
}
catch {
    $botRunning = $false
}

if (-not $botRunning) {
    Write-Host '[BOT_DESLIGADO] O processo ASTHEN BOT não está ativo (ou o bloqueio local é antigo).'
    Write-Host 'Inicie o bot por INICIAR.bat ou pela tarefa ASTHEN BOT e execute este script novamente.'
    exit 10
}

# Five short attempts provide a bounded startup grace period for the HTTP API.
$apiReady = $false
for ($attempt = 1; $attempt -le 5; $attempt++) {
    try {
        $response = Invoke-WebRequest -Uri $healthUrl -Method Get -TimeoutSec 2 -UseBasicParsing -Headers @{ 'Cache-Control' = 'no-cache' }
        $health = $response.Content | ConvertFrom-Json
        if ([int]$response.StatusCode -eq 200 -and $health.status -ceq 'ok') {
            $apiReady = $true
            break
        }
    }
    catch {
        # Keep the next bounded attempt; no credentials are sent to /healthz.
    }
    if ($attempt -lt 5) {
        Start-Sleep -Seconds 1
    }
}

if (-not $apiReady) {
    Write-Host ('[API_INDISPONIVEL] O bot está em execução, mas GET ' + $healthUrl + ' não respondeu com HTTP 200 / status=ok.')
    Write-Host 'Confira o console/log do ASTHEN BOT, DKB_HOST e DKB_PORT. O túnel não será iniciado.'
    exit 11
}

$cloudflared = Join-Path $ProjectRoot 'cloudflared.exe'
if (-not (Test-Path -LiteralPath $cloudflared -PathType Leaf)) {
    $cloudflaredCommand = Get-Command cloudflared.exe -ErrorAction SilentlyContinue
    if (-not $cloudflaredCommand) {
        $cloudflaredCommand = Get-Command cloudflared -ErrorAction SilentlyContinue
    }
    if ($cloudflaredCommand) {
        $cloudflared = $cloudflaredCommand.Source
    }
}

if (-not (Test-Path -LiteralPath $cloudflared -PathType Leaf)) {
    Write-Host '[TUNEL_INDISPONIVEL] cloudflared.exe não foi encontrado nesta pasta nem no PATH.'
    Write-Host 'Baixe o executável oficial: https://developers.cloudflare.com/tunnel/downloads/'
    exit 12
}

# Acquire an OS-backed exclusive file handle before checking or starting cloudflared.
# The handle is released automatically if this PowerShell process exits unexpectedly.
$lockSeed = $ProjectRoot.ToLowerInvariant() + '|' + $Port
$hashProvider = [System.Security.Cryptography.SHA256]::Create()
try {
    $lockHash = [BitConverter]::ToString($hashProvider.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($lockSeed))).Replace('-', '').Substring(0, 20)
}
finally {
    $hashProvider.Dispose()
}
$tunnelLockPath = Join-Path ([System.IO.Path]::GetTempPath()) ('asthen-tunnel-' + $lockHash + '.lock')
try {
    $tunnelLockStream = [System.IO.File]::Open($tunnelLockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
}
catch [System.IO.IOException] {
    Write-Host '[TUNEL_JA_ATIVO] Outra janela já está verificando ou mantendo o túnel desta API. Nenhum processo duplicado foi iniciado.'
    exit 0
}

# Prevent duplicate Quick Tunnels pointing to the same local API port.
$duplicatePattern = '(?i)--url\s+http://127\.0\.0\.1:' + $Port + '(\s|$)'
$existingTunnels = @(
    Get-CimInstance -ClassName Win32_Process -Filter "Name = 'cloudflared.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -match $duplicatePattern }
)
if ($existingTunnels.Count -gt 0) {
    $existingPid = $existingTunnels[0].ProcessId
    Write-Host ('[TUNEL_JA_ATIVO] Já existe um cloudflared apontando para a API local (PID ' + $existingPid + ').')
    Write-Host 'Não foi iniciado outro processo. Use a janela do túnel que já está aberta.'
    exit 0
}

function Get-NewTunnelOutput {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][ref]$Offset
    )
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        return ''
    }
    try {
        $content = [System.IO.File]::ReadAllText($Path)
        if ($content.Length -le $Offset.Value) {
            return ''
        }
        $newText = $content.Substring($Offset.Value)
        $Offset.Value = $content.Length
        return $newText
    }
    catch {
        return ''
    }
}

$logPrefix = Join-Path ([System.IO.Path]::GetTempPath()) ('asthen-cloudflared-' + [Guid]::NewGuid().ToString('N'))
$stdoutPath = $logPrefix + '.stdout.log'
$stderrPath = $logPrefix + '.stderr.log'
$cloudflaredProcess = $null
$exitCode = 13

try {
    $upstream = 'http://127.0.0.1:' + $Port
    $cloudflaredProcess = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel', '--url', $upstream) -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath

    $stdoutOffset = 0
    $stderrOffset = 0
    $startupOutput = ''
    $publicUrl = $null
    $startupDeadline = [DateTime]::UtcNow.AddSeconds(30)

    while (-not $publicUrl -and [DateTime]::UtcNow -lt $startupDeadline -and -not $cloudflaredProcess.HasExited) {
        $stdoutChunk = Get-NewTunnelOutput -Path $stdoutPath -Offset ([ref]$stdoutOffset)
        $stderrChunk = Get-NewTunnelOutput -Path $stderrPath -Offset ([ref]$stderrOffset)
        if ($stdoutChunk) {
            Write-Host -NoNewline $stdoutChunk
            $startupOutput += $stdoutChunk
        }
        if ($stderrChunk) {
            Write-Host -NoNewline $stderrChunk
            $startupOutput += $stderrChunk
        }

        $urlMatch = [regex]::Match($startupOutput, 'https://[a-z0-9-]+\.trycloudflare\.com', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
        if ($urlMatch.Success) {
            $publicUrl = $urlMatch.Value
            break
        }
        Start-Sleep -Milliseconds 300
    }

    # Drain any final bytes after an early process exit.
    $stdoutChunk = Get-NewTunnelOutput -Path $stdoutPath -Offset ([ref]$stdoutOffset)
    $stderrChunk = Get-NewTunnelOutput -Path $stderrPath -Offset ([ref]$stderrOffset)
    if ($stdoutChunk) { Write-Host -NoNewline $stdoutChunk; $startupOutput += $stdoutChunk }
    if ($stderrChunk) { Write-Host -NoNewline $stderrChunk; $startupOutput += $stderrChunk }
    if (-not $publicUrl) {
        $urlMatch = [regex]::Match($startupOutput, 'https://[a-z0-9-]+\.trycloudflare\.com', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
        if ($urlMatch.Success) { $publicUrl = $urlMatch.Value }
    }

    if (-not $publicUrl) {
        if ($cloudflaredProcess.HasExited) {
            Write-Host ('[TUNEL_INDISPONIVEL] cloudflared encerrou antes de publicar a URL (código ' + $cloudflaredProcess.ExitCode + ').')
        }
        else {
            Write-Host '[TUNEL_INDISPONIVEL] Nenhuma URL trycloudflare.com foi publicada em 30 segundos; o processo será encerrado.'
        }
        $exitCode = 13
    }
    else {
        Write-Host ''
        Write-Host ('[TUNEL_ATIVO] URL HTTPS: ' + $publicUrl)
        Write-Host 'Mantenha esta janela aberta. Pressione Ctrl+C para encerrar o túnel.'
        while (-not $cloudflaredProcess.HasExited) {
            $stdoutChunk = Get-NewTunnelOutput -Path $stdoutPath -Offset ([ref]$stdoutOffset)
            $stderrChunk = Get-NewTunnelOutput -Path $stderrPath -Offset ([ref]$stderrOffset)
            if ($stdoutChunk) { Write-Host -NoNewline $stdoutChunk }
            if ($stderrChunk) { Write-Host -NoNewline $stderrChunk }
            Start-Sleep -Milliseconds 750
        }
        $stdoutChunk = Get-NewTunnelOutput -Path $stdoutPath -Offset ([ref]$stdoutOffset)
        $stderrChunk = Get-NewTunnelOutput -Path $stderrPath -Offset ([ref]$stderrOffset)
        if ($stdoutChunk) { Write-Host -NoNewline $stdoutChunk }
        if ($stderrChunk) { Write-Host -NoNewline $stderrChunk }
        Write-Host ''
        Write-Host ('[TUNEL_INDISPONIVEL] O processo cloudflared foi encerrado (código ' + $cloudflaredProcess.ExitCode + ').')
        $exitCode = 13
    }
}
catch {
    Write-Host ('[TUNEL_INDISPONIVEL] Não foi possível iniciar/acompanhar cloudflared: ' + $_.Exception.Message)
    $exitCode = 13
}
finally {
    if ($cloudflaredProcess -and -not $cloudflaredProcess.HasExited) {
        try {
            $cloudflaredProcess.Kill()
            $cloudflaredProcess.WaitForExit(3000) | Out-Null
        }
        catch {
            # Best effort: only the child process started by this script is targeted.
        }
    }
    if ($tunnelLockStream) {
        $tunnelLockStream.Dispose()
    }
    Remove-Item -LiteralPath $stdoutPath, $stderrPath -Force -ErrorAction SilentlyContinue
}

exit $exitCode
