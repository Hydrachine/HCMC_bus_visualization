# HCMC Bus Visualization

---

## Note

- This website is optimized only on Windows
- This project uses static IPv4 address of the device hosts it; therefore, make sure to update the IPv4 address in 6 following files the same as the IPv4 address of your device (you can run `ipconfig` to check IPv4):
 - `code/index.html`
 - `mapdata/config.json`
 - `mapdata/styles/basic.json`
 - `auto_run.bat`
 - `run.py`
 - `server.py`

---

## Updates

### Update 04/12/2026

- Rearrange the folder `mapdata` to make it tidier
- Receive new data about HCMC bus-stops / bus stations
- Convert `9-routes/operational_GTFS/stations.scv` to `mapdata/files/bus_stations.geojson`  
- Add a new object `bus-stations` in `mapdata/config.json`
- Add a new object `bus-station` in `mapdata/styles/basic.json`, replace the attribute `source` from `hcmc` to `bus-stations`, and then remove `"source-layer": "poi"` in `"id": "bus-station"`
- Remove the old filter in default map, which was: `"filter": ["all", ["==", ["geometry-type"], "Point"], ["any", ["==", ["get", "subclass"], "bus_stop"], ["==", ["get", "subclass"], "bus_station"], ["==", ["get", "class"], "bus"]]]`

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