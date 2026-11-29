# Registers the announcer as a Windows Task Scheduler task.
# Run from an *administrator* PowerShell:
#   powershell -ExecutionPolicy Bypass -File scripts\windows\install_task.ps1
#
# - Starts at logon (audio only works inside a logged-on user session)
# - Runs with highest privileges (needed to flush the ARP cache)
# - Re-checks every 5 minutes and restarts the program if it has died
# - Never starts a second copy while one is running
param(
    [string]$TaskName = "WifiArrivalAnnouncer"
)
$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$pythonw = Join-Path $root ".venv\Scripts\pythonw.exe"
$config = Join-Path $root "config.yaml"

if (-not (Test-Path $pythonw)) { throw "Not found: $pythonw  (create the venv first, see README)" }
if (-not (Test-Path $config))  { throw "Not found: $config  (copy config.example.yaml to config.yaml first)" }

$user = "$env:USERDOMAIN\$env:USERNAME"

$action = New-ScheduledTaskAction -Execute $pythonw `
    -Argument "-m announcer --config `"$config`"" `
    -WorkingDirectory $root

$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $user
$atLogon.Delay = "PT30S"   # wait for Wi-Fi / audio devices after logon
$watchdog = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 5)

$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -MultipleInstances IgnoreNew `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
    -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action `
    -Trigger @($atLogon, $watchdog) -Principal $principal -Settings $settings `
    -Description "Wi-Fi arrival announcer (station style)" -Force | Out-Null

Start-ScheduledTask -TaskName $TaskName
Write-Host "Registered and started task '$TaskName'."
Write-Host "Log file: $root\logs\announcer.log"
