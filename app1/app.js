/* ---------------------------------------------------------------------
 * Local fallback engine — identical logic to optimizer.js on the server.
 * Used automatically if /api/optimize-routes can't be reached (e.g. this
 * page was opened directly as a file, or the server isn't running).
 * Keeps the demo working end-to-end with zero setup.
 * ------------------------------------------------------------------- */
function haversineKm(a, b) {
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat/2)**2 + Math.cos(toRad(a.lat))*Math.cos(toRad(b.lat))*Math.sin(dLng/2)**2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
function clusterBySweep(depot, tasks, workers) {
  const withAngle = tasks.map(t => ({...t, _a: Math.atan2(t.lat-depot.lat, t.lng-depot.lng)}));
  withAngle.sort((a,b) => a._a - b._a);
  const buckets = Array.from({length: workers}, () => []);
  withAngle.forEach((t,i) => buckets[i % workers].push(t));
  return buckets;
}
function nearestNeighborOrder(depot, tasks, w=0.4) {
  const remaining = [...tasks], route = [];
  let current = depot;
  while (remaining.length) {
    let bestIdx = 0, bestScore = Infinity;
    remaining.forEach((t, idx) => {
      const score = haversineKm(current, t) - w * (t.priority ?? 1);
      if (score < bestScore) { bestScore = score; bestIdx = idx; }
    });
    current = remaining.splice(bestIdx, 1)[0];
    route.push(current);
  }
  return route;
}
function routeDistance(depot, ordered) {
  let total = 0, current = depot;
  for (const t of ordered) { total += haversineKm(current, t); current = t; }
  return total;
}
function twoOpt(depot, ordered, maxPasses=20) {
  let route = [...ordered], improved = true, passes = 0;
  while (improved && passes < maxPasses) {
    improved = false; passes++;
    for (let i = 0; i < route.length-1; i++) {
      for (let j = i+1; j < route.length; j++) {
        const candidate = [...route.slice(0,i), ...route.slice(i,j+1).reverse(), ...route.slice(j+1)];
        if (routeDistance(depot, candidate) < routeDistance(depot, route) - 1e-9) {
          route = candidate; improved = true;
        }
      }
    }
  }
  return route;
}
function optimizeRoutesLocal({ depot, workers, tasks, priorityWeight = 0.4 }) {
  const w = Math.max(1, Math.min(workers ?? 1, tasks.length || 1));
  const clusters = clusterBySweep(depot, tasks, w);
  const routes = clusters.map((clusterTasks, idx) => {
    if (!clusterTasks.length) return { worker: idx+1, stops: [], totalDistanceKm: 0 };
    const ordered = twoOpt(depot, nearestNeighborOrder(depot, clusterTasks, priorityWeight));
    const stops = ordered.map((t, si) => ({ order: si+1, id: t.id, label: t.label ?? t.id, lat: t.lat, lng: t.lng, priority: t.priority ?? 1 }));
    return { worker: idx+1, stops, totalDistanceKm: Number(routeDistance(depot, ordered).toFixed(2)) };
  });
  const totalDistanceKm = Number(routes.reduce((s,r) => s + r.totalDistanceKm, 0).toFixed(2));
  return { routes, unassignedTasks: [], meta: { totalDistanceKm, workers: w, taskCount: tasks.length } };
}

/* ---------------------------------------------------------------------
 * Road-following directions
 * Uses the public OSRM demo routing server to fetch an actual road
 * geometry through the depot + a worker's stops, in the order the
 * optimizer already produced. Falls back to a straight polyline
 * (previous behaviour) if the routing request fails, so the demo never
 * breaks if OSRM is unreachable or rate-limits the request.
 * ------------------------------------------------------------------- */
async function fetchRoadRoute(depot, stops) {
  const coords = [depot, ...stops].map(p => `${p.lng},${p.lat}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('OSRM request failed');
  const data = await res.json();
  if (!data.routes || !data.routes.length) throw new Error('No route returned');
  return data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
}

const WORKER_COLORS = ['#2FBF9F', '#F2A93B', '#EF6B5B', '#8B7FE8', '#59A6E0', '#D688C7', '#7BD389', '#E8B84B'];

const map = L.map('map', { zoomControl: true }).setView([22.5726, 88.3639], 13);
L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
  attribution: '&copy; OpenStreetMap &copy; CARTO',
  subdomains: 'abcd',
  maxZoom: 19
}).addTo(map);

let tasks = [];
let taskMarkers = [];
let routeLayers = [];
let depotMarker = null;
let taskCounter = 0;
let clickMode = 'task'; // 'task' | 'depot' — which one map clicks place

const depotIcon = L.divIcon({
  className: '', html: '<div style="width:16px;height:16px;border-radius:50%;background:#59A6E0;border:2px solid #fff;box-shadow:0 0 8px #59A6E0;"></div>',
  iconSize: [16,16], iconAnchor: [8,8]
});

function taskIcon(priority) {
  const size = 8 + Math.min(priority || 1, 5) * 1.6;
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:#EF6B5B;border:2px solid #fff;opacity:0.9;"></div>`,
    iconSize: [size,size], iconAnchor: [size/2,size/2]
  });
}

function refreshDepotMarker() {
  const lat = parseFloat(document.getElementById('depotLat').value);
  const lng = parseFloat(document.getElementById('depotLng').value);
  if (depotMarker) map.removeLayer(depotMarker);
  if (!isNaN(lat) && !isNaN(lng)) {
    depotMarker = L.marker([lat, lng], { icon: depotIcon }).addTo(map).bindTooltip('Depot', {permanent:false});
  }
}

function setDepot(lat, lng) {
  document.getElementById('depotLat').value = lat.toFixed(6);
  document.getElementById('depotLng').value = lng.toFixed(6);
  refreshDepotMarker();
}

document.getElementById('depotLat').addEventListener('change', refreshDepotMarker);
document.getElementById('depotLng').addEventListener('change', refreshDepotMarker);
refreshDepotMarker();

/* --- Map click mode: place depot vs place a collection point --- */
const modeTaskBtn = document.getElementById('modeTaskBtn');
const modeDepotBtn = document.getElementById('modeDepotBtn');

function setClickMode(mode) {
  clickMode = mode;
  modeTaskBtn.classList.toggle('active', mode === 'task');
  modeDepotBtn.classList.toggle('active', mode === 'depot');
}
modeTaskBtn.addEventListener('click', () => setClickMode('task'));
modeDepotBtn.addEventListener('click', () => setClickMode('depot'));

map.on('click', (e) => {
  if (clickMode === 'depot') {
    setDepot(e.latlng.lat, e.latlng.lng);
  } else {
    addTask(e.latlng.lat, e.latlng.lng, Math.ceil(Math.random()*5));
  }
});

function addTask(lat, lng, priority) {
  taskCounter++;
  const id = 'task-' + taskCounter;
  const task = { id, lat, lng, priority, label: 'Stop ' + taskCounter };
  tasks.push(task);
  const marker = L.marker([lat, lng], { icon: taskIcon(priority) })
    .addTo(map)
    .bindTooltip(`${task.label} (priority ${priority})`);
  taskMarkers.push(marker);
  updateTaskCount();
}

function updateTaskCount() {
  document.getElementById('taskCountVal').textContent = tasks.length;
  document.getElementById('tickTasks').textContent = tasks.length;
}

function clearAll() {
  tasks = [];
  taskMarkers.forEach(m => map.removeLayer(m));
  taskMarkers = [];
  routeLayers.forEach(l => map.removeLayer(l));
  routeLayers = [];
  updateTaskCount();
  document.getElementById('tickDist').textContent = '—';
  document.getElementById('tickWorkers').textContent = '—';
  document.getElementById('tickStatus').textContent = 'IDLE';
  document.getElementById('results').innerHTML = '<h2>Output</h2><div class="empty-state">No routes yet. Add tasks and click Optimize Routes.</div>';
}

document.getElementById('clearBtn').addEventListener('click', clearAll);

document.getElementById('genBtn').addEventListener('click', () => {
  const center = map.getCenter();
  for (let i = 0; i < 10; i++) {
    const lat = center.lat + (Math.random() - 0.5) * 0.03;
    const lng = center.lng + (Math.random() - 0.5) * 0.03;
    addTask(lat, lng, Math.ceil(Math.random()*5));
  }
});

document.getElementById('optimizeBtn').addEventListener('click', async () => {
  if (tasks.length === 0) {
    alert('Add at least one task first (click the map or generate sample tasks).');
    return;
  }
  const depot = {
    lat: parseFloat(document.getElementById('depotLat').value),
    lng: parseFloat(document.getElementById('depotLng').value)
  };
  const workers = parseInt(document.getElementById('workers').value, 10) || 1;
  const priorityWeight = parseFloat(document.getElementById('priorityWeight').value) || 0;

  document.getElementById('tickStatus').textContent = 'OPTIMIZING…';
  const payload = { depot, workers, priorityWeight, tasks };
  let data, engineUsed = 'API';

  try {
    const res = await fetch('/api/optimize-routes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || 'API returned an error');
    }
    data = await res.json();
  } catch (err) {
    // API unreachable (server not running, or page opened as a local file) —
    // fall back to the identical algorithm running client-side.
    console.warn('API call failed, using local fallback engine:', err.message);
    data = optimizeRoutesLocal(payload);
    engineUsed = 'LOCAL';
  }

  await renderRoutes(depot, data, engineUsed);
});

async function renderRoutes(depot, data, engineUsed) {
  routeLayers.forEach(l => map.removeLayer(l));
  routeLayers = [];

  const resultsEl = document.getElementById('results');
  resultsEl.innerHTML = '<h2>Output</h2>';

  document.getElementById('tickStatus').textContent = 'DRAWING ROADS…';

  for (let idx = 0; idx < data.routes.length; idx++) {
    const route = data.routes[idx];
    if (route.stops.length === 0) continue;
    const color = WORKER_COLORS[idx % WORKER_COLORS.length];

    let latlngs;
    try {
      latlngs = await fetchRoadRoute(depot, route.stops);
    } catch (err) {
      // Routing service unreachable/rate-limited — fall back to straight legs.
      console.warn(`Road routing failed for worker ${route.worker}, using straight line:`, err.message);
      latlngs = [[depot.lat, depot.lng], ...route.stops.map(s => [s.lat, s.lng])];
    }

    const line = L.polyline(latlngs, { color, weight: 3, opacity: 0.85 }).addTo(map);
    routeLayers.push(line);

    const card = document.createElement('div');
    card.className = 'worker-card';
    card.style.setProperty('--w-color', color);
    card.innerHTML = `
      <div class="wtitle"><span>Worker ${route.worker}</span><span class="wdist">${route.totalDistanceKm} km</span></div>
      <ol>${route.stops.map(s => `<li><b>${s.label}</b> — priority ${s.priority}</li>`).join('')}</ol>
    `;
    resultsEl.appendChild(card);
  }

  document.getElementById('tickWorkers').textContent = data.meta.workers;
  document.getElementById('tickTasks').textContent = data.meta.taskCount;
  document.getElementById('tickDist').textContent = data.meta.totalDistanceKm + ' km';
  document.getElementById('tickStatus').textContent = engineUsed === 'API' ? 'OPTIMIZED (API)' : 'OPTIMIZED (LOCAL)';
}