$ErrorActionPreference = 'Stop'

try {
    $task = Get-ScheduledTask -TaskName 'ASTHEN BOT' -ErrorAction SilentlyContinue
    if ($null -eq $task) {
        Write-Output 'ABSENT'
        exit 0
    }

    if ($task.State -eq 'Disabled') {
        Write-Output 'DISABLED'
    }
    else {
        Write-Output 'ENABLED'
    }
    exit 0
}
catch {
    exit 1
}
