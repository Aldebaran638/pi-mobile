# pi-mobile: 把 Windows 所有网卡(含 ZeroTier/zt0)的 4780 端口转发进 WSL2
# 用法: 右键"以管理员身份运行 PowerShell",然后:
#   powershell -ExecutionPolicy Bypass -File .\windows-portproxy.ps1
# 场景: 首次配置,或 wsl --shutdown 重启后 WSL IP 变化时重跑。

$ErrorActionPreference = "Stop"

# 1. 探测当前 WSL IP(取第一个 IPv4)
$wslIp = (& wsl -d Ubuntu hostname -I).Trim().Split(" ")[0]
if (-not $wslIp) { Write-Error "取不到 WSL IP,先运行 wsl 让发行版起来"; exit 1 }
Write-Host "WSL IP: $wslIp" -ForegroundColor Cyan

# 2. 重置旧转发规则,重建
netsh interface portproxy reset | Out-Null
netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=4780 connectaddress=$wslIp connectport=4780

# 3. 防火墙放行(已存在则跳过)
$rule = Get-NetFirewallRule -DisplayName "pi-mobile-4780" -ErrorAction SilentlyContinue
if (-not $rule) {
    New-NetFirewallRule -DisplayName "pi-mobile-4780" -Direction Inbound -Protocol TCP -LocalPort 4780 -Action Allow | Out-Null
    Write-Host "防火墙规则已创建" -ForegroundColor Green
} else {
    Write-Host "防火墙规则已存在,跳过" -ForegroundColor Green
}

Write-Host ""
Write-Host "完成。现在可以:" -ForegroundColor Green
Write-Host "  Windows 本机:  http://localhost:4780/?token=..."
Write-Host "  手机 ZeroTier: http://<Windows的ZeroTier地址>:4780/?token=..."
Write-Host "token 在 WSL: cat ~/.pi-mobile/token"
