@echo off
setlocal
cd /d "%~dp0"
echo ============================================
echo  Project Task Management
echo ============================================
where python >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python is not installed or not on PATH.
  echo Install Python 3.10+ from https://www.python.org/downloads/
  echo Tick "Add python.exe to PATH" during setup, then run this file again.
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not on PATH.
  echo Install Node.js LTS from https://nodejs.org/ then run this file again.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found. Reinstall Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)
if not exist "backend\.venv\Scripts\python.exe" (
  echo Creating backend virtual environment...
  python -m venv backend\.venv
  if errorlevel 1 ( echo [ERROR] Could not create virtual environment. & pause & exit /b 1 )
  echo Installing backend libraries...
  backend\.venv\Scripts\python.exe -m pip install --upgrade pip
  backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  if errorlevel 1 ( echo [ERROR] Backend install failed. Check your internet connection. & pause & exit /b 1 )
)
backend\.venv\Scripts\python.exe -c "import fastapi, uvicorn, jwt" >nul 2>nul
if errorlevel 1 (
  echo Installing/updating backend libraries...
  backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  if errorlevel 1 ( echo [ERROR] Backend install failed. Check your internet connection. & pause & exit /b 1 )
)
if not exist "frontend\node_modules" (
  echo Installing frontend libraries - first run only, please wait...
  pushd frontend
  call npm install
  if errorlevel 1 ( echo [ERROR] Frontend install failed. Check your internet connection. & popd & pause & exit /b 1 )
  popd
)
echo Starting backend on http://127.0.0.1:8000 ...
start "Project Task Management - Backend" cmd /k backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000
echo Starting frontend on http://127.0.0.1:5173 ...
start "Project Task Management - Frontend" cmd /k "cd /d %~dp0frontend && npm run dev"
timeout /t 4 /nobreak >nul
start http://127.0.0.1:5173
echo.
echo App is starting. Browser: http://127.0.0.1:5173
echo Login: admin / admin123
echo Keep the two server windows open. Close them to stop the app.
pause
