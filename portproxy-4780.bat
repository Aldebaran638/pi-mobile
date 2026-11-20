@echo off
rem pi-mobile: 把 Windows 所有网卡的 4780 端口转发进 WSL2(管理员运行)
rem 场景: 首次配置,或 wsl --shutdown 重启后 WSL IP 变化
for /f "tokens=1" %%i in ('wsl -d Ubuntu hostname -I 2^>nul') do set WSLIP=%%i
if not defined WSLIP (echo 取不到 WSL IP,先运行一次 wsl & exit /b 1)
echo WSL IP = %WSLIP%
netsh interface portproxy reset >nul
netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=4780 connectaddress=%WSLIP% connectport=4780
netsh advfirewall firewall delete rule name="pi-mobile-4780" >nul 2>&1
netsh advfirewall firewall add rule name="pi-mobile-4780" dir=in action=allow protocol=TCP localport=4780
echo 完成: 0.0.0.0:4780 -^> %WSLIP%:4780
