@echo off
setlocal

set "APP_NAME=financebro-backend"
if not "%~1"=="" set "APP_NAME=%~1"

cd /d "%~dp0"
echo Installing server dependencies...
cd /d "%~dp0server"
call npm install
if errorlevel 1 exit /b 1

echo Initializing PostgreSQL database tables...
cd /d "%~dp0"
node scripts/setup_db.cjs
if errorlevel 1 exit /b 1

echo Restarting PM2 app: %APP_NAME%
pm2 restart "%APP_NAME%" --update-env
if errorlevel 1 (
  echo PM2 app "%APP_NAME%" was not found. Starting it from ecosystem.config.cjs...
  cd /d "%~dp0"
  pm2 start ecosystem.config.cjs --only "%APP_NAME%" --update-env
  if errorlevel 1 exit /b 1
)

pm2 save
echo FinanceBro Backend is running on http://localhost:5001
