@echo off
title Run Project System

REM Always use manual IP, not DHCP
set LOCAL_IP=0.0.0.0

@echo off
echo Đang khởi tạo môi trường ảo Python...
python3 -m venv .venv

echo Đang kích hoạt môi trường ảo...
call .venv\Scripts\activate

echo Đang cài đặt các thư viện từ requirements.txt...
pip install -r requirements.txt

echo Dang chay data records...
node code/index_records_list.js

echo Dang tao symbol table...
node code/sample_symbol_table.js

echo Da cap nhat data records. Chuyen huong den server....

echo Mo TileServer...
docker run -d --name HCMC_bus_visualization -v "%cd%/mapdata:/data" -p 8080:8080 maptiler/tileserver-gl

echo Dang cho TileServer...
timeout /t 5 /nobreak >nul

echo Mo Web Server...
start cmd /k python server.py

echo Dang cho Web Server...
timeout /t 2 /nobreak >nul

echo Mo browser...
start http://%LOCAL_IP%:6767

echo.
echo He thong dang chay:
echo - Truy cap frontend: http://%LOCAL_IP%:6767
echo - Truy cap backend (ban do TileServer): http://%LOCAL_IP%:8080

pause