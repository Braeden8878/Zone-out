@echo off
rem Double-click to host Zone Out from this PC. Friends get a link that works from anywhere.
title Zone Out host
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\host-windows.ps1"
