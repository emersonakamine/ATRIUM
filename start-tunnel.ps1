# BP Eventos - Tunnel + Notificacao WhatsApp
# Sobe o cloudflared e manda a URL no WhatsApp quando disponivel

$EvolutionUrl = 'http://localhost:8081'
$EvolutionKey = 'evolution-bp-eventos-2026'
$Instance = 'bp-eventos'
$Phone = '5544999956011'
$Log = "$env:TEMP\cf-tunnel.log"
$ErrLog = "$env:TEMP\cf-tunnel-err.log"
$StatusLog = "$env:TEMP\bp-tunnel-status.log"

function Write-Status([string]$msg) {
  $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $msg"
  Add-Content -Path $StatusLog -Value $line
  Write-Host $line
}

Write-Status 'Iniciando tunnel...'

# Matar cloudflared antigo
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2

# Limpar logs
Remove-Item $Log, $ErrLog -ErrorAction SilentlyContinue

# Iniciar tunnel
Start-Process -FilePath 'cloudflared' `
  -ArgumentList @('tunnel', '--url', 'http://localhost:3002') `
  -RedirectStandardOutput $Log `
  -RedirectStandardError $ErrLog `
  -WindowStyle Minimized

# Esperar URL (ate 90s)
$url = ''
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 3
  $content = ''
  if (Test-Path $Log) { $content += Get-Content $Log -Raw -ErrorAction SilentlyContinue }
  if (Test-Path $ErrLog) { $content += Get-Content $ErrLog -Raw -ErrorAction SilentlyContinue }

  if ($content -match '(https://[a-z0-9\-]+\.trycloudflare\.com)') {
    $url = $Matches[1]
    break
  }
}

if (-not $url) {
  Write-Status 'ERRO: URL do tunnel nao encontrada em 90s'
  exit 1
}

Write-Status "Tunnel URL: $url"

# Enviar no WhatsApp via Evolution API (com retry: Evolution pode estar subindo)
$msg = "BP Eventos - Nova URL do tunnel:`n$url`n`nAcesse e faca login com admin@eventiza.com.br"
$body = @{ number = $Phone; text = $msg } | ConvertTo-Json -Compress
$bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($body)
$headers = @{ 'Content-Type' = 'application/json'; 'apikey' = $EvolutionKey }

$enviado = $false
for ($t = 1; $t -le 5; $t++) {
  try {
    $resp = Invoke-RestMethod -Uri "$EvolutionUrl/message/sendText/$Instance" `
      -Method Post -Headers $headers -Body $bodyBytes -TimeoutSec 20
    Write-Status "WhatsApp enviado (tentativa $t): id=$($resp.key.id)"
    $enviado = $true
    break
  } catch {
    Write-Status "WhatsApp tentativa $t falhou: $($_.Exception.Message)"
    Start-Sleep -Seconds 10
  }
}

if (-not $enviado) {
  Write-Status 'ERRO: nao foi possivel enviar a URL no WhatsApp apos 5 tentativas'
  exit 1
}

Write-Status 'Concluido: tunnel no ar e URL enviada no WhatsApp.'
