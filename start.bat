@echo off
echo ==============================================
echo   OnlineBanoCRM - Local Launcher
echo ==============================================
echo.

echo [1/2] Checking MySQL database...
tasklist /FI "IMAGENAME eq mysqld.exe" 2>NUL | find /I /N "mysqld.exe">NUL
if "%ERRORLEVEL%"=="0" (
    echo MySQL is already running on port 3306.
) else (
    echo Starting MySQL in background...
    start /B "" "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqld.exe" --defaults-file="C:\ProgramData\MySQL\MySQL Server 8.4\my.ini"
    timeout /t 5 /nobreak >nul
)

echo.
echo [2/2] Starting OnlineBanoCRM Server...
echo App will be available at: http://localhost:4000
echo.
npm start
