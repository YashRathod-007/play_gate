param(
    [switch]$Nuitka
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Python = Join-Path $Root ".venv\Scripts\python.exe"

if (-not (Test-Path $Python)) {
    throw "Virtual environment not found at $Python"
}

Push-Location $Root
try {
    Write-Host "1/3 Generating app/assets/icon.ico..."
    & $Python "tools\make_icon.py"
    if ($LASTEXITCODE -ne 0) { throw "Icon generation failed." }

    if ($Nuitka) {
        Write-Host "2/3 Checking Nuitka..."
        & $Python -c "import nuitka" 2>$null
        if ($LASTEXITCODE -ne 0) {
            & $Python -m pip install nuitka ordered-set zstandard
            if ($LASTEXITCODE -ne 0) { throw "Failed to install Nuitka." }
        }

        Write-Host "3/3 Building dist\PlayGate.exe with Nuitka..."
        & $Python -m nuitka `
            --onefile `
            --windows-console-mode=disable `
            --enable-plugin=tk-inter `
            --windows-icon-from-ico="app\assets\icon.ico" `
            --include-data-files="app\assets\play gate logo.png=app/assets/play gate logo.png" `
            --output-dir=dist `
            --output-filename=PlayGate.exe `
            "app\main.py"
        if ($LASTEXITCODE -ne 0) { throw "Nuitka build failed." }
    } else {
        Write-Host "2/3 Checking PyInstaller..."
        & $Python -c "import PyInstaller" 2>$null
        if ($LASTEXITCODE -ne 0) {
            & $Python -m pip install pyinstaller
            if ($LASTEXITCODE -ne 0) { throw "Failed to install PyInstaller." }
        }

        Write-Host "3/3 Building dist\PlayGate.exe with PyInstaller..."
        & $Python -m PyInstaller `
            --noconfirm `
            --clean `
            --onefile `
            --windowed `
            --name PlayGate `
            --icon "app\assets\icon.ico" `
            --add-data "build\assets\play gate logo.png;app\assets" `
            --collect-all customtkinter `
            --exclude-module unittest `
            --exclude-module pydoc `
            --exclude-module doctest `
            "app\main.py"
        if ($LASTEXITCODE -ne 0) { throw "PyInstaller build failed." }
    }

    $ExePath = Join-Path $Root "dist\PlayGate.exe"
    if (-not (Test-Path $ExePath)) { throw "Expected executable not found at $ExePath" }
    $SizeMB = [math]::Round((Get-Item $ExePath).Length / 1MB, 2)
    Write-Host "Done! Built $ExePath ($SizeMB MB)"
}
finally {
    Pop-Location
}
