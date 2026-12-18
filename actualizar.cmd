@echo off
rem Abre la web de la luz (precios, generacion y costes). Cierra esta ventana para apagarla.
chcp 65001 >nul
title Web de la luz
start "" "http://localhost:8766"
node "%~dp0servidor.js"
if errorlevel 1 pause
