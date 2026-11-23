@echo off
rem pi-mobile: 把 Windows 的 4780(生产)和 4781(测试)端口转发进 WSL2,防火墙按来源收紧(管理员运行)
rem 场景: 首次配置,或 wsl --shutdown 重启后 WSL IP 变化,或换了网络子网
rem 规则: LAN 规则只放行当前局域网子网;ZT 规则只放行你的 ZeroTier 地址;
rem       其他任何来源(含公网)一律被 Windows 防火墙默认策略丢弃
for /f "tokens=1" %%i in ('wsl -d Ubuntu hostname -I 2^>nul') do set WSLIP=%%i
if not defined WSLIP (echo 取不到 WSL IP,先运行一次 wsl & exit /b 1)
echo WSL IP = %WSLIP%
netsh interface portproxy reset >nul
netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=4780 connectaddress=%WSLIP% connectport=4780
netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=4781 connectaddress=%WSLIP% connectport=4781
rem 探测默认路由所在网卡的子网(跳过 ZeroTier 的 10.x 网卡)
for /f "use
backq tokens=1" %%s in (`powershell -NoProfile -Command "$r = Get-NetRoute -DestinationPrefix 0.0.0.0/0 ^| Where-Object { -not (Get-NetIPAddress -InterfaceIndex $_.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).IPAddress.StartsWith('10.') } ^| Select-Object -First 1; if ($r) { $ip = Get-NetIPAddress -InterfaceIndex $r.ifIndex -AddressFamily IPv4; $a = [byte[]]([System.Net.IPAddress]::Parse($ip.IPAddress)).GetAddressBytes(); $pl = $ip.PrefixLength; for ($i = 0; $i -lt 4; $i++) { $sh = $pl - $i * 8; if ($sh -ge 8) { $pl -= 8 } else { $a[$i] = $a[$i] -band (0xFF -sh (8 - $sh)); $pl = 0 } }; ([System.Net.IPAddress]$a).ToString() + '/' + $ip.PrefixLength }"`) do set LANSUBNET=%%s
netsh advfirewall firewall delete rule name="pi-mobile-4780" >nul 2>&1
netsh advfirewall firewall delete rule name="pi-mobile-4780-lan" >nul 2>&1
netsh advfirewall firewall delete rule name="pi-mobile-4780-zt" >nul 2>&1
netsh advfirewall firewall delete rule name="pi-mobile-4781-lan" >nul 2>&1
netsh advfirewall firewall delete rule name="pi-mobile-4781-zt" >nul 2>&1
if defined LANSUBNET (
  netsh advfirewall firewall add rule name="pi-mobile-4780-lan" dir=in action=allow protocol=TCP localport=4780 remoteip=%LANSUBNET%
  netsh advfirewall firewall add rule name="pi-mobile-4781-lan" dir=in action=allow protocol=TCP localport=4781 remoteip=%LANSUBNET%
  echo 防火墙: 局域网 %LANSUBNET% 放行 4780+4781
) else (
  netsh advfirewall firewall add rule name="pi-mobile-4780-lan" dir=in action=allow protocol=TCP localport=4780
  netsh advfirewall firewall add rule name="pi-mobile-4781-lan" dir=in action=allow protocol=TCP localport=4781
  echo 警告: 没探到局域网子网,LAN 规则退回无来源限制,请手动补 remoteip
)
netsh advfirewall firewall add rule name="pi-mobile-4780-zt" dir=in action=allow protocol=TCP localport=4780 remoteip=10.252.221.218
netsh advfirewall firewall add rule name="pi-mobile-4781-zt" dir=in action=allow protocol=TCP localport=4781 remoteip=10.252.221.218
echo 防火墙: ZeroTier 10.252.221.218 放行 4780+4781
echo 完成: 0.0.0.0:4780 -^> %WSLIP%:4780 且 0.0.0.0:4781 -^> %WSLIP%:4781(其他来源全部拒绝)
