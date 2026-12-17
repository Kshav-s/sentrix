# Creates a Windows task that reads the AAStocks vote totals once a day (under $0.01 a run).
# It refuses to install until written permission is recorded in config/universe.yaml.
# Remove it with:  Unregister-ScheduledTask -TaskName "hsent AAStocks daily votes"
param([string]$At = "18:30")    # this computer's local time; Hong Kong closes at 16:10 HKT

$root = Split-Path $PSScriptRoot -Parent
$python = Join-Path $root ".venv\Scripts\python.exe"
$permission = & $python -c "from hsent.common import config; print(config()['aastocks_written_permission'] or '')"
if ($LASTEXITCODE -ne 0) { throw "Could not read config/universe.yaml." }
if (-not "$permission".Trim()) {
    Write-Output "Not installed: no written permission from AAStocks is recorded in config/universe.yaml."
    exit 1
}

$log = Join-Path $root "data\aastocks_daily.log"
$command = "/c `"`"$python`" -m hsent fetch --sources aastocks >> `"$log`" 2>&1`""
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument $command -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName "hsent AAStocks daily votes" -Action $action -Trigger $trigger -Settings $settings -ErrorAction Stop | Out-Null
Write-Output "Installed: daily at $At. Permission on record: $permission"
