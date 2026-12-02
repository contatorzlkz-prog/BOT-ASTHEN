$ErrorActionPreference = 'Stop'

try {
    $task = Get-ScheduledTask -TaskName 'ASTHEN BOT' -ErrorAction Stop
}
catch {
    # Only a genuinely missing task counts as ABSENT; all query/permission errors abort.
    $missingTask = ($_.CategoryInfo.Category -eq [System.Management.Automation.ErrorCategory]::ObjectNotFound) -or ($_.Exception.HResult -eq -2147024894) -or ($_.FullyQualifiedErrorId -match 'NoMSFT_ScheduledTaskObjectsFound')
    if ($missingTask) {
        Write-Output 'ABSENT'
        exit 0
    }
    exit 1
}

if ($null -eq $task) {
    exit 1
}

if ($task.State -eq 'Disabled') {
    Write-Output 'DISABLED'
}
else {
    Write-Output 'ENABLED'
}
exit 0
