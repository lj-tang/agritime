# 全量测试入口（Windows 用）。Linux / macOS / CI 用 deploy/tools/test-all.sh。
#
#   pwsh -File deploy/tools/test-all.ps1
#
# 顺序与 test-all.sh 对齐：编译 → 后端回归 → 前端测试 → 契约 → 数据 → 小程序 → 静态审计 → 接口冒烟 → E2E。
# 注意：后端 Store/Reminder/Sensor 测试会写 backend/var/，DSH 沙箱下需要
#       danger-full-access；普通终端（管理员或对仓库有写权限）直接跑即可。
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $Root

function Invoke-Step([string]$Name, [scriptblock]$Block) {
    Write-Host "== $Name =="
    & $Block
    if ($LASTEXITCODE -ne 0) {
        throw "$Name 失败（exit $LASTEXITCODE）"
    }
}

Invoke-Step "1/9 后端编译" {
    New-Item -ItemType Directory -Force -Path "backend\build\classes" | Out-Null
    $src = Get-ChildItem backend\src -Recurse -Filter *.java | ForEach-Object { $_.FullName }
    javac --release 21 -encoding UTF-8 -d backend\build\classes $src
}

Invoke-Step "2/9 后端回归测试" {
    $out = "backend\build\test-classes"
    New-Item -ItemType Directory -Force -Path $out | Out-Null
    $tests = Get-ChildItem backend\test\com -Recurse -Filter *Test.java | ForEach-Object { $_.FullName }
    javac -encoding UTF-8 -cp "backend\build\classes" -d $out $tests
    $cp = "backend\build\classes;$out"
    foreach ($t in $tests) {
        $cls = ($t -replace [regex]::Escape("$Root\backend\test\"), "") -replace "\\", "." -replace "\.java$", ""
        Write-Host "--- $cls ---"
        java -cp $cp $cls
        if ($LASTEXITCODE -ne 0) { throw "$cls 失败" }
    }
}

Invoke-Step "3/9 前端页面测试" {
    node frontend/tests/pages.test.js
}

Invoke-Step "4/9 契约校验" {
    node shared/constants/validate-contracts.js
}

Invoke-Step "5/9 数据资产接线检查" {
    python deploy/tools/check-data-assets.py
}

Invoke-Step "6/9 小程序共享模块漂移检查" {
    node miniprogram/scripts/verify.js
}

Invoke-Step "7/9 静态全仓审计" {
    python deploy/tools/static-audit.py
}

if ($env:SKIP_SMOKE -eq "1") {
    Write-Host "SKIP_SMOKE=1，跳过接口冒烟"
} else {
    Invoke-Step "8/9 登录态接口冒烟" {
        $healthOk = $false
        try { $healthOk = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:8080/health").StatusCode -eq 200 } catch {}
        $proc = $null
        $oldRegister = $env:AUTH_ALLOW_REGISTER
        if (-not $healthOk) {
            # 线上默认关闭注册；冒烟要建临时账号，这里显式打开，且必须在 backend/ 工作目录启动。
            $env:AUTH_ALLOW_REGISTER = "true"
            $proc = Start-Process -FilePath java -ArgumentList @('-cp','build/classes','com.cropcalendar.Server') `
                -WorkingDirectory (Join-Path $Root 'backend') -PassThru -NoNewWindow
            for ($i = 0; $i -lt 30; $i++) {
                try {
                    if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 "http://127.0.0.1:8080/health").StatusCode -eq 200) {
                        $healthOk = $true; break
                    }
                } catch { Start-Sleep -Milliseconds 500 }
            }
        }
        try {
            if (-not $healthOk) { throw "后端未能在 8080 启动" }
            python deploy/tools/smoke-auth-flows.py
            if ($LASTEXITCODE -ne 0) { throw "接口冒烟失败" }
        } finally {
            if ($proc) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
            $env:AUTH_ALLOW_REGISTER = $oldRegister
        }
    }
}

if ($env:SKIP_E2E -eq "1") {
    Write-Host "SKIP_E2E=1，跳过浏览器测试"
} else {
    Invoke-Step "9/9 浏览器冒烟测试" {
        node frontend/tests/e2e/run.js
    }
}

Write-Host "全部通过。"
