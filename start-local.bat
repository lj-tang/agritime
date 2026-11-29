@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem ============================================================
rem  Agritime local one-click launcher
rem  Double-click to start; force rebuild: start-local.bat rebuild
rem  Optional overrides:
rem    START_LOCAL_JAVA   = full path to java.exe
rem    START_LOCAL_JAVAC  = full path to javac.exe
rem    START_LOCAL_NODE   = full path to node.exe
rem ============================================================

set "JAVA="
set "JAVAC="
set "NODE="

rem 1) explicit overrides
if defined START_LOCAL_JAVA set "JAVA=%START_LOCAL_JAVA%"
if defined START_LOCAL_JAVAC set "JAVAC=%START_LOCAL_JAVAC%"
if defined START_LOCAL_NODE set "NODE=%START_LOCAL_NODE%"

rem 2) JAVA_HOME
if not defined JAVA if defined JAVA_HOME if exist "%JAVA_HOME%\bin\java.exe" set "JAVA=%JAVA_HOME%\bin\java.exe"
if not defined JAVAC if defined JAVA_HOME if exist "%JAVA_HOME%\bin\javac.exe" set "JAVAC=%JAVA_HOME%\bin\javac.exe"

rem 3) PATH: store the full path, not the bare command name
if not defined JAVA for /f "delims=" %%i in ('where java 2^>nul') do if not defined JAVA set "JAVA=%%i"
if not defined JAVAC for /f "delims=" %%i in ('where javac 2^>nul') do if not defined JAVAC set "JAVAC=%%i"

rem 4) common fallback locations
if not defined JAVA if exist "E:\DevTools\jdk-26\bin\java.exe" set "JAVA=E:\DevTools\jdk-26\bin\java.exe"
if not defined JAVAC if exist "E:\DevTools\jdk-26\bin\javac.exe" set "JAVAC=E:\DevTools\jdk-26\bin\javac.exe"
if not defined JAVA if exist "E:\DevTools\Intellij_IDEA2026\jbr\bin\java.exe" set "JAVA=E:\DevTools\Intellij_IDEA2026\jbr\bin\java.exe"
if not defined JAVAC if exist "E:\DevTools\Intellij_IDEA2026\jbr\bin\javac.exe" set "JAVAC=E:\DevTools\Intellij_IDEA2026\jbr\bin\javac.exe"

rem 5) infer javac from java
if not defined JAVAC if defined JAVA for %%J in ("%JAVA%") do if exist "%%~dpJjavac.exe" set "JAVAC=%%~dpJjavac.exe"

rem 6) Node.js
if not defined NODE if exist "E:\DevTools\nodejs\node.exe" set "NODE=E:\DevTools\nodejs\node.exe"
if not defined NODE for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE set "NODE=%%i"

if not defined JAVA (
  echo [ERROR] Java not found. Install JDK 17+ or set JAVA_HOME / START_LOCAL_JAVA.
  pause
  exit /b 1
)
if not exist "%JAVA%" (
  echo [ERROR] Java path does not exist: %JAVA%
  pause
  exit /b 1
)
if not defined JAVAC (
  echo [ERROR] javac not found. Install a full JDK, not only a JRE.
  pause
  exit /b 1
)
if not exist "%JAVAC%" (
  echo [ERROR] javac path does not exist: %JAVAC%
  pause
  exit /b 1
)
if not defined NODE (
  echo [ERROR] Node.js not found. Install Node 18+ or set START_LOCAL_NODE.
  pause
  exit /b 1
)
if not exist "%NODE%" (
  echo [ERROR] Node path does not exist: %NODE%
  pause
  exit /b 1
)

echo.
echo Using Java : %JAVA%
echo Using javac: %JAVAC%
echo Using Node : %NODE%
echo.

cd backend
set "NEED_BUILD=0"
if /i "%~1"=="rebuild" set "NEED_BUILD=1"
if not exist "build\classes-local\com\cropcalendar\Server.class" set "NEED_BUILD=1"

if "!NEED_BUILD!"=="1" (
  echo [1/3] Compiling backend, first run takes about 10-20 seconds...
  if not exist "build\classes-local" mkdir "build\classes-local"
  dir /s /b src\*.java > "build\sources.txt"
  "%JAVAC%" -encoding UTF-8 -nowarn -d "build\classes-local" "@build\sources.txt"
  if errorlevel 1 (
    echo.
    echo [ERROR] Compilation failed. Check javac output above.
    pause
    exit /b 1
  )
  echo       Compile OK
) else (
  echo [1/3] Existing local classes found, skip compile. Force with: start-local.bat rebuild
)

echo [2/3] Starting backend at http://127.0.0.1:8080 ...
start "Agritime-backend" cmd /k ""%JAVA%" -Dfile.encoding=UTF-8 -cp build\classes-local com.cropcalendar.Server"
cd ..
ping -n 4 127.0.0.1 >nul

echo [3/3] Starting frontend at http://127.0.0.1:3000 ...
start "Agritime-frontend" cmd /k ""%NODE%" deploy\dev-server.js"
ping -n 3 127.0.0.1 >nul

start "" http://127.0.0.1:3000/

echo.
echo ============================================================
echo  Started.
echo    Home : http://127.0.0.1:3000/
echo    API  : http://127.0.0.1:8080/health
echo.
echo  Stop  : close the two opened console windows.
echo  Java changes : start-local.bat rebuild
echo  Frontend changes: just refresh the browser.
echo ============================================================
echo.
pause
