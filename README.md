# AeroLab

A browser-based aerospace engineering workspace for exploring aerodynamic designs and orbital calculations.

## Tools

- **Wind Tunnel** — interactive 2D D2Q9 and 3D D3Q19 lattice Boltzmann flow simulation, including STL and OBJ import.
- **Wing Design** — trapezoidal wing geometry, area, aspect ratio, mean aerodynamic chord, sweep and taper. Send a design to the tunnel.
- **Atmosphere** — standard atmospheric properties, Mach number and Reynolds number up to 20 km.
- **Flight Performance** — idealized stall speed, drag polar, best glide speed and propeller shaft power.
- **Mass & Balance** — longitudinal center of gravity and static margin based on a user-provided neutral point.
- **Orbit Planner** — Earth orbits and ideal coplanar Hohmann transfers.

## Run locally

Serve this directory using a local web server. For example, run `python3 -m http.server 8000` and open `http://localhost:8000`. A modern browser with WebGL 2 gives the best 3D view. Computation runs locally in the browser. Imported models are not uploaded.

## Files

- `index.html` — interface and page structure
- `assets/css/styles.css` — responsive styles
- `assets/js/app.js` — simulation, rendering and engineering calculators
- `LICENSE` — MIT license

## Engineering limitations

The CFD model is a coarse, low-Reynolds-number educational simulation with voxel boundaries. It has no turbulence model and results are sensitive to grid resolution and boundary conditions. Physical speed is used for dimensional scaling at the simulated Reynolds number. A previous NACA 0012 grid comparison showed approximately 21% variation in lift coefficient, so verify mesh and time convergence before comparing cases. The other tools also use simplified assumptions shown in the interface. These results are not validated for flight safety, certification, or design decisions.

## License

MIT. See [LICENSE](LICENSE).
