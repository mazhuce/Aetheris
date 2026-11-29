param([string]$ModelsDirectory)

$ErrorActionPreference = 'Stop'
$repository = Split-Path -Parent $PSScriptRoot
if (-not $ModelsDirectory) {
    $ModelsDirectory = Join-Path $repository '.local-run/interview-speech'
}
New-Item -ItemType Directory -Path $ModelsDirectory -Force | Out-Null
@('*.tar.bz2', '*.partial') | Set-Content -LiteralPath (Join-Path $ModelsDirectory '.dockerignore') -Encoding ascii
$senseDirectory = Join-Path $ModelsDirectory 'sensevoice'
New-Item -ItemType Directory -Path $senseDirectory -Force | Out-Null

function Receive-ModelFile([string]$Url, [string]$Destination, [string]$Sha256) {
    if ((Test-Path -LiteralPath $Destination -PathType Leaf) -and
        (Get-FileHash -Algorithm SHA256 -LiteralPath $Destination).Hash -eq $Sha256) {
        return
    }
    $partial = "$Destination.partial"
    & curl.exe -fLS --retry 2 $Url -o $partial
    if ($LASTEXITCODE -ne 0) { throw "Download failed for $Url" }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $partial).Hash -ne $Sha256) {
        throw "Checksum mismatch for $Url"
    }
    Move-Item -LiteralPath $partial -Destination $Destination -Force
}

$archive = Join-Path $ModelsDirectory 'kokoro.tar.bz2'
$kokoro = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_1.tar.bz2'
$sense = 'https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main'
Receive-ModelFile $kokoro $archive '259C9C8BC906D6078E4E0570421885DABB68B539C2F970FCBB890A58EEAF3E9C'
Receive-ModelFile "$sense/model.int8.onnx" (Join-Path $senseDirectory 'model.int8.onnx') 'C71F0CE00BEC95B07744E116345E33D8CBBE08CEF896382CF907BF4B51A2CD51'
Receive-ModelFile "$sense/tokens.txt" (Join-Path $senseDirectory 'tokens.txt') 'F449EB28DC567533D7FA59BE34E2ABCA8784F771850C78A47FB731A31429A1DC'

& tar.exe -xf $archive -C $ModelsDirectory
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the Kokoro archive.' }
Write-Output "Interview speech models are ready in $ModelsDirectory"
