@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0"
if errorlevel 1 exit /b 1
set "EXIT_CODE=0"
set "SHOW_OTP_LOG_HINT=0"
set "ACTION=%~1"
if "%ACTION%"=="" set "ACTION=start"
if /I "%ACTION%"=="start" goto start
if /I "%ACTION%"=="setup" goto setup
if /I "%ACTION%"=="demo" goto demo
if /I "%ACTION%"=="server" goto server
if /I "%ACTION%"=="stop" goto stop
if /I "%ACTION%"=="logs" goto logs
if /I "%ACTION%"=="check" goto check
if /I "%ACTION%"=="help" goto help
if /I "%ACTION%"=="doctor" goto doctor
set "EXIT_CODE=2"
goto help

:demo
rem DEMO uses explicit synthetic fixtures; it does not edit .env or production data.
set "EVENTS_FILE=examples/events.json"
echo WARNING: DEMO MODE - ALL 85 EVENTS ARE FICTIONAL TEST RECORDS.
goto start

:setup
call :require_node
if errorlevel 1 goto failed
call :require_docker
if errorlevel 1 goto failed
call :init_env
if errorlevel 1 goto failed
call npm.cmd install
if errorlevel 1 goto failed
if not exist "otp\data\ztm.gtfs.zip" goto download
if not exist "otp\data\pomorskie.osm.pbf" goto download
echo Using existing GTFS and OSM. This does not refresh the schedule.
goto configure

:download
call npm.cmd run data:download
if errorlevel 1 goto failed

:configure
rem otp/config is the authoritative configuration; setup also updates existing copies.
for %%F in (build-config.json router-config.json otp-config.json) do (
    copy /Y "otp\config\%%F" "otp\data\%%F" >nul
    if errorlevel 1 goto failed
)
docker.exe compose build otp
if errorlevel 1 goto failed
rem Stop the old OTP before rebuilding: do not run two JVMs against one graph.
docker.exe compose stop otp
if errorlevel 1 goto failed
docker.exe compose run --rm otp-build
if errorlevel 1 goto failed
if not exist "otp\data\graph.obj" (
    echo ERROR: OTP did not create otp\data\graph.obj.
    goto failed
)
goto start

:start
call :require_node
if errorlevel 1 goto failed
call :require_docker
if errorlevel 1 goto failed
call :init_env
if errorlevel 1 goto failed
if not exist "otp\data\graph.obj" (
    echo ERROR: Missing OTP graph. First run: .\start.cmd setup
    goto failed
)
if not exist "node_modules\typescript\bin\tsc" (
    call npm.cmd install
    if errorlevel 1 goto failed
)
docker.exe compose up -d otp
if errorlevel 1 goto failed
node "scripts\wait-for-otp.mjs"
if errorlevel 1 (
    docker.exe compose logs --tail 60 otp
    goto failed
)
echo OTP API is ready. To check actual tram routes run: .\start.cmd check
goto server

:server
call :require_node
if errorlevel 1 goto failed
call :init_env
if errorlevel 1 goto failed
echo Starting the HTTP backend. See the server output for its address.
echo Ctrl+C stops the backend. Stop OTP separately with: .\start.cmd stop
call npm.cmd run serve
if errorlevel 1 goto failed
goto done

:stop
call :require_docker
if errorlevel 1 goto failed
docker.exe compose stop otp
if errorlevel 1 goto failed
echo OTP stopped. Stop the Node backend in its terminal with Ctrl+C.
goto done

:logs
call :require_docker
if errorlevel 1 goto failed
docker.exe compose logs -f --tail 100 otp
if errorlevel 1 goto failed
goto done

:check
call :require_node
if errorlevel 1 goto failed
call :init_env
if errorlevel 1 goto failed
call npm.cmd run routing:check
if errorlevel 1 goto failed
goto done

:require_node
where node >nul 2>&1
if errorlevel 1 (
    echo ERROR: Install Node.js with npm and reopen the terminal.
    exit /b 1
)
node -e "if (Number(process.versions.node.split('.')[0]) < 20) { console.error('Node.js 20 or newer is required.'); process.exit(1); }"
if errorlevel 1 exit /b 1
where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo ERROR: npm.cmd is not available in PATH.
    exit /b 1
)
exit /b 0

:doctor
call :require_docker
if errorlevel 1 goto failed
where.exe docker.exe
docker.exe --version
if errorlevel 1 goto failed
docker.exe compose version
if errorlevel 1 goto failed
echo OK: Docker responds and the selected engine uses Linux containers.
echo This checks Docker only, not Node.js, the OTP graph or routing.
goto done

:find_docker
rem Respect an existing CLI/context; do not silently change the Docker context.
where.exe docker.exe >nul 2>&1
if not errorlevel 1 exit /b 0
rem Optional custom installation directory, set in the launching terminal.
if defined DOCKER_BIN if exist "%DOCKER_BIN%\docker.exe" (
    set "PATH=%DOCKER_BIN%;%PATH%"
    exit /b 0
)
rem Per-user and all-users Docker Desktop locations. Changes are local to this script.
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" (
    set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
    exit /b 0
)
if exist "%ProgramFiles%\Docker\Docker\resources\bin\docker.exe" (
    set "PATH=%ProgramFiles%\Docker\Docker\resources\bin;%PATH%"
    exit /b 0
)
rem A 32-bit terminal may use ProgramFiles for the x86 directory.
if defined ProgramW6432 if exist "%ProgramW6432%\Docker\Docker\resources\bin\docker.exe" (
    set "PATH=%ProgramW6432%\Docker\Docker\resources\bin;%PATH%"
    exit /b 0
)
exit /b 1

:require_docker
set "SHOW_OTP_LOG_HINT=0"
call :find_docker
if errorlevel 1 (
    echo ERROR: docker.exe was not found in PATH or standard Docker Desktop folders.
    echo If Docker Desktop is not installed, install it and open it from Start.
    echo If already installed, reopen the terminal and VS Code after installation.
    echo For a custom location, set DOCKER_BIN to the folder containing docker.exe.
    echo PowerShell example: $env:DOCKER_BIN = 'D:\Docker\resources\bin'
    echo Then run: .\start.cmd doctor
    exit /b 1
)
docker.exe compose version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Docker CLI was found, but Docker Compose v2 is unavailable.
    echo Run docker compose version to see the error, or repair Docker Desktop.
    exit /b 1
)
docker.exe info >nul 2>&1
if errorlevel 1 (
    echo ERROR: Docker CLI was found, but the selected engine is not responding.
    echo Open Docker Desktop and check that its engine has started.
    echo If Desktop is running, check docker info and docker context ls.
    exit /b 1
)
set "DOCKER_OS="
for /f "delims=" %%T in ('docker.exe info --format "{{.OSType}}" 2^>nul') do set "DOCKER_OS=%%T"
if not defined DOCKER_OS (
    echo ERROR: Cannot confirm the Docker engine operating system.
    echo Run docker info to inspect the engine status.
    exit /b 1
)
if /I not "%DOCKER_OS%"=="linux" (
    echo ERROR: The selected Docker engine does not use Linux containers.
    echo In Docker Desktop use Switch to Linux containers, then retry.
    exit /b 1
)
set "SHOW_OTP_LOG_HINT=1"
exit /b 0

:init_env
if exist ".env" exit /b 0
if not exist ".env.example" (
    echo ERROR: Run this script from the unpacked planer-dnia-transport project.
    exit /b 1
)
copy /Y ".env.example" ".env" >nul
if errorlevel 1 exit /b 1
exit /b 0

:help
echo Usage: .\start.cmd [setup^|start^|demo^|server^|stop^|logs^|check^|doctor^|help]
echo   setup  Install, download missing data, rebuild graph, then start.
echo   start  Start existing OTP graph, wait for GraphQL, then serve HTTP.
echo   demo   Same as start, but with 85 FICTIONAL test events. Never for production.
echo   server Start only Node HTTP server; dependencies must be installed.
echo   stop   Stop only OTP. Ctrl+C stops Node in its own terminal.
echo   logs   Follow OTP logs.
echo   check  Run the existing live routing smoke test.
echo   doctor Check Docker CLI, Compose and the Linux container engine.
goto done

:failed
set "EXIT_CODE=1"
echo.
echo ERROR: Command failed. See the output above; later steps were not run.
if "%SHOW_OTP_LOG_HINT%"=="1" echo For OTP startup problems use: .\start.cmd logs
if not "%SHOW_OTP_LOG_HINT%"=="1" echo Fix the prerequisite error above before inspecting OTP logs.

:done
popd
endlocal & exit /b %EXIT_CODE%
