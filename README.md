# HCMC Bus Visualization

---

## Note

- This website is optimized only on Windows
- This project uses static IPv4 address of the device hosts it; therefore, make sure to update the IPv4 address in 5 following files the same as the IPv4 address of your device (you can run `ipconfig` to check IPv4):
 - `code/index.html`
 - `mapdata/styles/basic.json`
 - `auto_run.bat`
 - `run.py`
 - `server.py`

---

## Requirements

- `python3`
- Docker Desktop
- NodeJS
- `maplibre-gl-js@6.0.0-4` (I set-up it manually in `code/index.html`)

---

## How to setup

- If you want to automate, just open `auto_run.bat`
- Otherwise, run the following command prompts in order:
   `python3 -m venv .venv`
   `.venv\Scripts\activate`
   `python3 run.py`