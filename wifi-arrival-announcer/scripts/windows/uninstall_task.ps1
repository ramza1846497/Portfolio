# Stops and removes the scheduled task. Run from an administrator PowerShell:
#   powershell -ExecutionPolicy Bypass -File scripts\windows\uninstall_task.ps1
param(
    [string]$TaskName = "WifiArrivalAnnouncer"
)
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Get-Process pythonw -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -like "*\.venv\Scripts\pythonw.exe" } |
    ForEach-Object {
        $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)").CommandLine
        if ($cmd -like "*-m announcer*") { Stop-Process -Id $_.Id -Force }
    }
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Host "Removed task '$TaskName'."
