# Author: Mugdha Vairagade
# Claude Code statusline: prints a short status and records 5-hour usage
# to loop/usage.json so the build loop can pause before the limit.
# macOS/Linux equivalent: pwsh -NoProfile -File loop/statusline.ps1
$ErrorActionPreference = 'SilentlyContinue'
$raw = $input | Out-String
$data = $raw | ConvertFrom-Json
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $dir 'usage.json'

$five = $data.rate_limits.five_hour
$parts = @($data.model.display_name)
if ($null -ne $five -and $null -ne $five.used_percentage) {
  $resetLocal = [DateTimeOffset]::FromUnixTimeSeconds([long]$five.resets_at).ToLocalTime()
  $record = [ordered]@{
    used_percentage = [double]$five.used_percentage
    resets_at       = [long]$five.resets_at
    resets_local    = $resetLocal.ToString('yyyy-MM-dd HH:mm')
    updated_at      = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  }
  # Write without BOM so any JSON reader can parse it.
  [IO.File]::WriteAllText($out, ($record | ConvertTo-Json -Compress))
  $parts += "5h: $([math]::Round($five.used_percentage))% (resets $($resetLocal.ToString('HH:mm')))"
}
if ($null -ne $data.context_window.used_percentage) {
  $parts += "ctx: $([math]::Round($data.context_window.used_percentage))%"
}
Write-Output ($parts -join ' | ')
