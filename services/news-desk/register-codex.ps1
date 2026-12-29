param(
  [Parameter(Mandatory=$true)][string]$State,
  [Parameter(Mandatory=$true)][string]$CodexExe
)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe).Source
$runner = Join-Path $PSScriptRoot 'codex-run.mjs'
$dir = (Resolve-Path -LiteralPath $State).Path
$exe = (Resolve-Path -LiteralPath $CodexExe).Path
if (!(Test-Path -LiteralPath (Join-Path $dir 'codex.sqlite')) -or $exe -notlike '*.exe') {
  throw 'Check private state directory and native Codex executable'
}
$start = (Get-Date).Date.AddHours((Get-Date).Hour).AddMinutes(2)
if ($start -le (Get-Date)) { $start = $start.AddHours(1) }
$name = 'SessionPath World News Codex'
$action = New-ScheduledTaskAction -Execute $node -Argument ('"{0}" "{1}" "{2}"' -f $runner,$dir,$exe)
$trigger = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 42)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Description 'Private SessionPath hourly subscription analysis'
Get-ScheduledTaskInfo -TaskName $name | Select-Object NextRunTime,LastTaskResult
