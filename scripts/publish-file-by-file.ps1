param(
    [string]$RemoteUrl = "https://github.com/guuly05/Billing-management-system-for-UOH.git",
    [string]$Branch = "main"
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

try {
    git rev-parse --is-inside-work-tree *> $null
    if ($LASTEXITCODE -ne 0) {
        git init --initial-branch $Branch
        if ($LASTEXITCODE -ne 0) { throw "Could not initialize Git repository." }
    }

    $origin = git remote get-url origin 2>$null
    if ($LASTEXITCODE -ne 0) {
        git remote add origin $RemoteUrl
        if ($LASTEXITCODE -ne 0) { throw "Could not add the origin remote." }
    } elseif ($origin.TrimEnd() -ne $RemoteUrl) {
        throw "The existing origin is '$origin', not '$RemoteUrl'. Refusing to push to the wrong repository."
    }

    $currentBranch = git branch --show-current
    if ($currentBranch -ne $Branch) {
        throw "Current branch is '$currentBranch'; expected '$Branch'. Refusing to publish an unexpected branch."
    }

    $files = @(git ls-files --modified --deleted --others --exclude-standard)
    if ($LASTEXITCODE -ne 0) { throw "Could not list changed files." }
    if ($files.Count -eq 0) {
        Write-Host "No non-ignored file changes to publish."
        exit 0
    }

    $pushed = $false
    foreach ($file in $files) {
        git add -A -- $file
        if ($LASTEXITCODE -ne 0) { throw "Could not stage '$file'." }
        git diff --cached --quiet
        if ($LASTEXITCODE -eq 0) { continue }

        git commit -m "Update $file"
        if ($LASTEXITCODE -ne 0) { throw "Could not commit '$file'." }

        if (-not $pushed) {
            git push --set-upstream origin $Branch
            $pushed = $true
        } else {
            git push origin $Branch
        }
        if ($LASTEXITCODE -ne 0) { throw "Push failed after committing '$file'. Check GitHub authentication and rerun the script to publish remaining changes." }
        Write-Host "Committed and pushed: $file"
    }
} finally {
    Pop-Location
}
