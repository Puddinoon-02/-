param(
    [string]$Message
)

$ErrorActionPreference = "Stop"

function Get-GitCommand {
    $git = Get-Command git -ErrorAction SilentlyContinue
    if ($git) {
        return $git.Source
    }

    $candidates = @(
        "C:\Program Files\Git\cmd\git.exe",
        "C:\Program Files\Git\bin\git.exe",
        "C:\Program Files (x86)\Git\cmd\git.exe",
        "$env:LOCALAPPDATA\Programs\Git\cmd\git.exe"
    )

    foreach ($candidate in $candidates) {
        if (Test-Path $candidate) {
            return $candidate
        }
    }

    throw "Git is not installed or not available in PATH. Install Git first, then rerun this script."
}

$git = Get-GitCommand

if (-not (Test-Path ".git\HEAD")) {
    & $git init
    & $git branch -M main
}

$status = & $git status --porcelain
if (-not $status) {
    Write-Host "No changes to back up."
    exit 0
}

if (-not $Message) {
    $Message = "Backup $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
}

& $git add .
& $git commit -m $Message

$remote = & $git remote
if ($remote -contains "origin") {
    & $git push
} else {
    Write-Host "Committed locally. No origin remote is configured yet, so nothing was pushed."
}
