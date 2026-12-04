import os
import webbrowser
import time

# Always use manual IP, not DHCP (config in Random hardware address)
local_ip = "0.0.0.0"

print("Đang chạy data records...")
os.system("node frontend/assets/js/index_records_list.js")
print("Đang tạo symbol table...")
os.system("node frontend/assets/js/sample_symbol_table.js")
print("Đã cập nhật data records. Chuyển hướng đến server....")

print("Mở TileServer...")
os.system("docker run -d --name HCMC_bus_visualization -v %cd%/mapdata:/data -p 8080:8080 maptiler/tileserver-gl")

print("Đang chờ TileServer...")
time.sleep(5)

print("Mở Web Server...")
os.system("start cmd /k python server.py")

time.sleep(2)

print("Mở browser...")
webbrowser.open(f"http://{local_ip}:6767")

print(f"\nHệ thống đang chạy:")
print(f"- Truy cập frontend từ máy này: http://localhost:6767")
print(f"- Truy cập frontend từ máy khác: http://{local_ip}:6767")
print(f"- Bản đồ TileServer: http://{local_ip}:8080")