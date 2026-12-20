[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('rehearse', 'overnight')]
    [string]$Mode,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^(?=.{1,48}$)[a-z0-9-]+$')]
    [string]$RunId,

    [switch]$ConfirmEightHours
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot

if ($Mode -eq 'overnight' -and -not $ConfirmEightHours) {
    throw 'Overnight mode requires -ConfirmEightHours.'
}

function Assert-ShiftPower {
    if (-not ('ShiftLaunch.PowerStatus' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace ShiftLaunch {
    [StructLayout(LayoutKind.Sequential)]
    public struct SYSTEM_POWER_STATUS {
        public byte ACLineStatus;
        public byte BatteryFlag;
        public byte BatteryLifePercent;
        public byte SystemStatusFlag;
        public uint BatteryLifeTime;
        public uint BatteryFullLifeTime;
    }
    public static class PowerStatus {
        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS status);
    }
}
'@
    }

    $powerStatus = New-Object ShiftLaunch.SYSTEM_POWER_STATUS
    if (-not [ShiftLaunch.PowerStatus]::GetSystemPowerStatus([ref]$powerStatus)) {
        throw 'Unable to determine AC power status; refusing overnight launch.'
    }
    Write-Host "AC power status $($powerStatus.ACLineStatus) (1 = connected)"
    if ($Mode -eq 'overnight' -and $powerStatus.ACLineStatus -ne 1) {
        throw 'Overnight mode requires AC power.'
    }
}

Assert-ShiftPower
$drive = [System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($repoRoot))
if (!(Test-Path -LiteralPath "$env:LOCALAPPDATA\Programs\tirion\tirion.exe" -PathType Leaf)) {
    throw 'Tirion CLI missing from the user installation directory.'
}
if ($drive.AvailableFreeSpace -lt 2GB) {
    throw 'At least 2 GB of free disk space is required.'
}

$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
    throw 'Node.js 24 or newer is required (node.exe was not found).'
}
$nodeVersionText = & $nodeCommand.Source --version
if ($LASTEXITCODE -ne 0 -or $nodeVersionText -notmatch '^v(\d+)') {
    throw 'Unable to determine the installed Node.js version.'
}
if ([int]$Matches[1] -lt 24) {
    throw "Node.js 24 or newer is required; found $nodeVersionText."
}

if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules') -PathType Container)) {
    throw 'Dependencies are not installed (node_modules is missing).'
}
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules\.bin\tsc.cmd') -PathType Leaf)) {
    throw 'Dependencies are not installed (TypeScript compiler is missing).'
}

if (-not ('ShiftLaunch.ExecutionState' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace ShiftLaunch {
    public static class ExecutionState {
        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint SetThreadExecutionState(uint flags);
    }
}
'@
}

$ES_CONTINUOUS = [uint32]2147483648
$ES_SYSTEM_REQUIRED = [uint32]0x00000001
$requestedState = [ShiftLaunch.ExecutionState]::SetThreadExecutionState($ES_CONTINUOUS -bor $ES_SYSTEM_REQUIRED)
if ($requestedState -eq 0) {
    throw 'Windows could not set the process execution-state power request; refusing launch.'
}

try {
    Push-Location -LiteralPath $repoRoot
    try {
        $env:RECEIPT_COMMIT = git rev-parse HEAD
        if ($LASTEXITCODE -ne 0) { throw 'Cannot identify the checkout.' }
        if ($Mode -eq 'overnight' -and (git status --porcelain)) { throw 'Use a clean checkout.' }
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) {
            exit $LASTEXITCODE
        }

        & node.exe (Join-Path $repoRoot 'scripts/check-django.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'Django payment preflight failed. Check requirements.txt and the payments-env sibling folder.' }
        $launchArgs = @($Mode, $RunId)
        if ($Mode -eq 'overnight') { $launchArgs += '--confirm-eight-hours' }
        & node.exe (Join-Path $repoRoot 'dist\src\overnight.js') @launchArgs
        if ($LASTEXITCODE -ne 0) {
            exit $LASTEXITCODE
        }
    }
    finally {
        Pop-Location
    }
}
finally {
    [void][ShiftLaunch.ExecutionState]::SetThreadExecutionState($ES_CONTINUOUS)
}
