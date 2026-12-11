<#
.SYNOPSIS
  Registers the silent FinPulse-TR-Sync Windows Task Scheduler job (runs daily at 10:00 AM + at logon when elevated).
.DESCRIPTION
  Uses pythonw.exe (zero console popup window) to run `scripts\tr_sync.py --scheduled` silently in the background.
  Logs output to %USERPROFILE%\.finpulse\tr-sync.log.
  If the cached ~/.pytr session is valid, it pushes live holdings to FinPulse automatically.
  If the session expired, it exits cleanly without hanging and optionally pings Discord.
#>

param(
  [string]$TaskName = "FinPulse-TR-Sync",
  [string]$FinPulseUrl = $(if ($env:FINPULSE_URL) { $env:FINPULSE_URL } else { "http://localhost:3000" })
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ScriptPath = Join-Path $RepoRoot "scripts\tr_sync.py"

if (-not (Test-Path $ScriptPath)) {
  throw "Could not find $ScriptPath"
}

$PythonwCmd = Get-Command pythonw -ErrorAction SilentlyContinue
if ($PythonwCmd) {
  $PythonExe = $PythonwCmd.Source
} else {
  $PythonCmd = Get-Command python -ErrorAction SilentlyContinue
  if (-not $PythonCmd) {
    throw "Python was not found in PATH. Install Python 3.10+ first."
  }
  $CandidatePythonw = Join-Path (Split-Path $PythonCmd.Source) "pythonw.exe"
  $PythonExe = if (Test-Path $CandidatePythonw) { $CandidatePythonw } else { $PythonCmd.Source }
}

$Arguments = "`"$ScriptPath`" --scheduled --url `"$FinPulseUrl`""

$Action = New-ScheduledTaskAction -Execute $PythonExe -Argument $Arguments -WorkingDirectory $RepoRoot
$TriggerDaily = New-ScheduledTaskTrigger -Daily -At 10:00AM
$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 5)

$IsAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator
)

if ($IsAdmin) {
  $TriggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $Triggers = @($TriggerLogon, $TriggerDaily)
} else {
  $Triggers = @($TriggerDaily)
}

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Triggers `
  -Settings $Settings `
  -Description "FinPulse silent Trade Republic holdings sync (pytr --v2 scheduled mode)" `
  -Force | Out-Null

Write-Host "Registered silent Windows Scheduled Task '$TaskName' -> $PythonExe $Arguments"
Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName, State | Format-Table -AutoSize
