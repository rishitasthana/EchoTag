$ErrorActionPreference = "Stop"
& "$PSScriptRoot\..\verification\.venv\Scripts\python.exe" "$PSScriptRoot\verify.py" @args
exit $LASTEXITCODE
