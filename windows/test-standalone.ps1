# Run on Windows with WebView2. No installed Node.js or test packages required.
param([string]$Exe = (Join-Path $PSScriptRoot '..\dist\Token-Atlas-windows-x64.exe'))
$ErrorActionPreference = 'Stop'
$source = (Get-Item -LiteralPath $Exe).FullName
Add-Type -AssemblyName System.Net.Http
if (-not ('AtlasTestWindow' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AtlasTestWindow {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(string name, string title);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")]
    public static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern uint GetCompressedFileSizeW(string path, IntPtr high);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
}
'@
}

function Start-AtlasProbe([switch]$Snapshot) {
    # Limit these environment changes to process creation, even on Windows PowerShell 5.1.
    $saved = @{}
    try {
        foreach ($key in $probeEnvironment.Keys) {
            $saved[$key] = [Environment]::GetEnvironmentVariable($key)
            [Environment]::SetEnvironmentVariable($key, $probeEnvironment[$key])
        }
        $start = @{ FilePath=$program; WorkingDirectory=$download; WindowStyle='Hidden'; PassThru=$true }
        if ($Snapshot) { $start.ArgumentList = '--snapshot' }
        Start-Process @start
    } finally {
        foreach ($key in $saved.Keys) { [Environment]::SetEnvironmentVariable($key, $saved[$key]) }
    }
}

function Test-AtlasUsage($view, $expected) {
    $rows = @($view.local.'2026-05-13')
    if ($view.agent.id -ne 'codex' -or $rows.Count -ne 1 -or $rows[0].name -ne 'Orion' -or
        $rows[0].tokens -ne $expected -or $view.errors -or $view.agent.problem) {
        throw "Expected one Orion project with $expected tokens."
    }
}

function Test-AtlasStartup([int]$run) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $process = Start-AtlasProbe
    $window = [IntPtr]::Zero
    $ready = $false
    $firstWindow = $null
    [uint32]$owner = 0
    try {
        do {
            if ($process.HasExited -or $watch.Elapsed.TotalSeconds -gt 45) {
                throw "Launch $run failed before the window and local service were ready."
            }
            Start-Sleep -Milliseconds 50
            $window = [AtlasTestWindow]::FindWindow("TokenAtlas.Desktop.$port", 'Token Atlas')
            if ($window -eq [IntPtr]::Zero) { continue }
            $null = [AtlasTestWindow]::GetWindowThreadProcessId($window, [ref]$owner)
            if ($owner -ne $process.Id) { throw 'Port already belongs to a different app instance.' }
            if ($null -eq $firstWindow) { $firstWindow = $watch.ElapsedMilliseconds }
            if ([AtlasTestWindow]::GetWindow($window, 5) -eq [IntPtr]::Zero) { continue } # GW_CHILD
            try { $ready = $http.GetStringAsync('health').GetAwaiter().GetResult() -eq 'token-atlas' }
            catch { $ready = $false }
        } until ($ready)
        "Launch $run, native window in $firstWindow ms, window and service ready in $($watch.ElapsedMilliseconds) ms"

        # Do not send a mutation to any other process that happened to bind the port.
        $listener = Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort $port
        $runtime = (Get-Process -Id $listener.OwningProcess).Path
        if (-not $runtime -or (Split-Path -Leaf $runtime) -ne 'node.exe' -or
            -not $runtime.StartsWith("$data\runtime\", [StringComparison]::OrdinalIgnoreCase)) {
            throw 'The service is not using the embedded Node runtime.'
        }
        $view = $http.GetStringAsync('api').GetAwaiter().GetResult() | ConvertFrom-Json
        if ($run -eq 1) {
            if ($view.agents.Count -ne 9 -or @($view.agents | Where-Object { $_.enabled -or $_.connected }).Count) {
                throw 'Expected nine unconnected apps on first launch.'
            }
            $body = [Net.Http.StringContent]::new('{"action":"connect","id":"codex"}', [Text.Encoding]::UTF8, 'application/json')
            $response = $http.PostAsync('agents', $body).GetAwaiter().GetResult()
            $null = $response.EnsureSuccessStatusCode()
            $response.Dispose()
            $body.Dispose()
        }
        do {
            if ($watch.Elapsed.TotalSeconds -gt 60) { throw 'Timed out reading the synthetic session.' }
            Start-Sleep -Milliseconds 100
            $view = $http.GetStringAsync('api').GetAwaiter().GetResult() | ConvertFrom-Json
        } while ($view.scanning)
        if (-not $view.agent.connected) { throw 'Codex connection was not saved.' }
        Test-AtlasUsage $view $totals[$run-1]
    } finally {
        if (-not $process.HasExited -and $window -ne [IntPtr]::Zero) {
            $null = [AtlasTestWindow]::GetWindowThreadProcessId($window, [ref]$owner)
            if ($owner -eq $process.Id) {
                $null = [AtlasTestWindow]::PostMessage($window, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
            }
        }
        if (-not $process.WaitForExit(8000)) {
            $process.Kill()
            throw 'The test window did not exit after WM_CLOSE.'
        }
        if ($process.ExitCode -ne 0) { throw "Launcher failed with exit code $($process.ExitCode)." }
    }
}

$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$name = 'Token Atlas probe ' + [guid]::NewGuid().ToString('N')
$root = Join-Path $temp $name
$download = Join-Path $root 'Single file'
$data = Join-Path $root 'Test data'
$codex = Join-Path $root 'Test Codex'
$handler = [Net.Http.HttpClientHandler]::new()
$handler.UseProxy = $false
$handler.AllowAutoRedirect = $false
$http = [Net.Http.HttpClient]::new($handler)
New-Item -ItemType Directory -Path $root | Out-Null
try {
    New-Item -ItemType Directory -Path $download, (Join-Path $codex 'sessions') | Out-Null
    $program = Join-Path $download 'Token Atlas.exe'
    Copy-Item -LiteralPath $source -Destination $program
    $probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $probe.Start()
    try { $port = $probe.LocalEndpoint.Port } finally { $probe.Stop() }
    $http.BaseAddress = [Uri]"http://127.0.0.1:$port/"
    $http.DefaultRequestHeaders.Add('X-Atlas', '1')
    $http.Timeout = [TimeSpan]::FromSeconds(4)
    $probeEnvironment = @{
        PATH = $download
        NODE_OPTIONS = $null
        NODE_PATH = $null
        TOKEN_ATLAS_PORT = [string]$port
        TOKEN_ATLAS_PORTABLE_DATA = $data
        WEBVIEW2_USER_DATA_FOLDER = Join-Path $root 'Test WebView2'
        CODEX_HOME = $codex
        TOKEN_ATLAS_CLAUDE_DIR = Join-Path $root 'Test Claude'
        TOKEN_ATLAS_ANTIGRAVITY_DIR = Join-Path $root 'Test Antigravity'
        TOKEN_ATLAS_GEMINI_DIR = Join-Path $root 'Test Gemini'
        TOKEN_ATLAS_OPENCODE_DIR = Join-Path $root 'Test OpenCode'
        TOKEN_ATLAS_QWEN_DIR = Join-Path $root 'Test Qwen'
        TOKEN_ATLAS_KIMI_DIR = Join-Path $root 'Test Kimi'
        TOKEN_ATLAS_DSH_DIR = Join-Path $root 'Test DSH'
        TOKEN_ATLAS_WORKBUDDY_DIR = Join-Path $root 'Test WorkBuddy'
    }
    $id = [guid]::NewGuid().ToString()
    $session = Join-Path $codex "sessions\rollout-$id.jsonl"
    $meta = @{type='session_meta'; payload=@{id=$id; cwd='C:/demo/Orion'; creator_account_id='test'; creator_user_id='sample'}}
    $utf8 = [Text.UTF8Encoding]::new($false)
    [IO.File]::WriteAllText($session, ($meta | ConvertTo-Json -Compress) + [Environment]::NewLine, $utf8)
    $totals = 713, 971
    foreach ($run in 1,2) {
        $sample = @{type='event_msg'; timestamp='2026-05-13T12:00:00'; payload=@{
            type='token_count'; info=@{total_token_usage=@{total_tokens=$totals[$run-1]}}
        }}
        [IO.File]::AppendAllText($session, ($sample | ConvertTo-Json -Compress -Depth 6) + [Environment]::NewLine, $utf8)
        Test-AtlasStartup $run
        $nodes = @(Get-ChildItem -LiteralPath "$data\runtime" -Filter node.exe -File -Recurse)
        if ($nodes.Count -ne 1) { throw 'Expected one embedded Node runtime.' }
        $node = $nodes[0]
        $disk = [AtlasTestWindow]::GetCompressedFileSizeW($node.FullName,[IntPtr]::Zero)
        if ($disk -eq [uint32]::MaxValue) { throw 'Could not measure the cached Node runtime.' }
        if ($run -eq 1) {
            # WOF is best effort. A volume without compression must still work.
            "Runtime size $($node.Length) bytes, $disk bytes on disk"
            $firstNode = $node
            $firstHash = (Get-FileHash -LiteralPath $node.FullName).Hash
        } elseif ($node.FullName -ne $firstNode.FullName -or $node.LastWriteTimeUtc -ne $firstNode.LastWriteTimeUtc -or
                  (Get-FileHash -LiteralPath $node.FullName).Hash -ne $firstHash) {
            throw 'Second launch did not reuse the same runtime.'
        }
    }
    if (@(Get-ChildItem -LiteralPath $download -Force).Count -ne 1) { throw 'Files left beside the executable.' }

    # Missing cached code should be restored from the EXE without losing the saved app.
    $servers = @(Get-ChildItem -LiteralPath "$data\app" -Filter server.mjs -File -Recurse)
    if ($servers.Count -ne 1) { throw 'Expected one cached app.' }
    $serverPath = $servers[0].FullName
    if (-not $serverPath.StartsWith("$data\app\", [StringComparison]::OrdinalIgnoreCase)) {
        throw 'App cache outside the isolated test folder.'
    }
    $hash = (Get-FileHash -LiteralPath $serverPath).Hash
    Move-Item -LiteralPath $serverPath -Destination (Join-Path $root 'saved-server.mjs')
    $export = Start-AtlasProbe -Snapshot
    if (-not $export.WaitForExit(30000)) { $export.Kill(); throw 'Snapshot export timed out.' }
    if ($export.ExitCode -ne 0 -or (Get-FileHash -LiteralPath $serverPath).Hash -ne $hash) {
        throw 'Could not restore the cached application.'
    }
    $html = [IO.File]::ReadAllText((Join-Path $data 'Token Atlas.private.html'))
    if ($html -notmatch '<script[^>]*id="state"[^>]*>([^<]+)</script>') { throw 'Missing snapshot data.' }
    Test-AtlasUsage ($Matches[1] | ConvertFrom-Json) $totals[1]
    'PASS: single EXE, isolated runtime, connection, incremental refresh, cache recovery and offline snapshot.'
} finally {
    $http.Dispose()
    $folder = Get-Item -LiteralPath $root
    if ($folder.FullName -ne (Join-Path $temp $name) -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Refusing to remove an unexpected test directory.'
    }
    # WebView2 may hold profile files for a moment after the host exits.
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        try { Remove-Item -LiteralPath $folder.FullName -Recurse -Force; break }
        catch { if ($attempt -eq 19) { throw }; Start-Sleep -Milliseconds 250 }
    }
}
