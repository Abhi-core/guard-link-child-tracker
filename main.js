import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut, updateProfile } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import { collection, query, where, onSnapshot, orderBy, limit, doc, getDoc, setDoc, updateDoc, addDoc, getDocs, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";

// GLOBAL STATE
let childName = "Child";
let parentName = "";
let deviceBattery = 78;
let isDevicePaired = false;
let currentDeviceId = "";
let locationUnsubscribe = null;
let lastPos = null;
let lastTime = null;

// PREMIUM GEOFENCE VARIABLES
let geofenceCenter = null;      // [lat, lng]
let geofenceRadius = 200;       // meters
let geofenceEnabled = false;
let geofenceCircleMap = null;   // Leaflet circle overlay on dashboard map
let geofenceCircleLive = null;  // Leaflet circle overlay on live map

// looping siren alarm state
let audioCtx = null;
let alarmOscillator = null;
let alarmOscillator2 = null;
let alarmGain = null;
let isAlarmPlaying = false;
let isAlarmMuted = false;

// THEME LOGIC
const themeToggle = document.getElementById('theme-toggle');
const sidebarThemeToggle = document.getElementById('sidebar-theme-toggle');
const currentTheme = localStorage.getItem('theme') || 'light';

const applyTheme = (theme) => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
    if (themeToggle) themeToggle.checked = (theme === 'dark');
    if (sidebarThemeToggle) sidebarThemeToggle.checked = (theme === 'dark');
};

if (currentTheme === 'dark') applyTheme('dark');

[themeToggle, sidebarThemeToggle].forEach(toggle => {
    if (toggle) {
        toggle.addEventListener('change', (e) => {
            applyTheme(e.target.checked ? 'dark' : 'light');
        });
    }
});

// AUTH STATE & INITIAL LOAD
onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = 'parent.html';
    } else {
        parentName = user.displayName || 'Parent';
        
        // Query Firestore to find the device owned by this user
        const devicesRef = collection(db, "devices");
        const q = query(devicesRef, where("owner", "==", user.uid), limit(1));
        
        try {
            const querySnapshot = await getDocs(q);
            if (!querySnapshot.empty) {
                const docSnap = querySnapshot.docs[0];
                currentDeviceId = docSnap.id;
                isDevicePaired = true;
                
                const data = docSnap.data();
                if (data.childName) childName = data.childName;
                if (data.parentName) parentName = data.parentName;
                if (data.label) {
                    const lInput = document.getElementById('devLabelInput');
                    if (lInput) lInput.value = data.label;
                }
            } else {
                isDevicePaired = false;
                currentDeviceId = "";
            }
        } catch (error) {
            console.error("Error fetching paired device:", error);
        }

        const pNameInput = document.getElementById('parentNameInput');
        if (pNameInput) pNameInput.value = parentName;

        const pEmailDisplay = document.getElementById('parentEmailDisplay');
        if (pEmailDisplay) pEmailDisplay.value = user.email;

        const cNameInput = document.getElementById('childNameInput');
        if (cNameInput) cNameInput.value = childName;

        updateUINames();
        checkConnectionState();
    }
});

// SIDEBAR & MODAL LOGIC
const hamburger = document.getElementById('hamburger');
const sidebar = document.querySelector('.sidebar');
const overlay = document.getElementById('sidebarOverlay');
const openPairModalBtn = document.getElementById('openPairModalBtn');
const sidebarPairBtn = document.getElementById('sidebarPairBtn');
const pairingModal = document.getElementById('pairingModal');
const closePairingModal = document.getElementById('closePairingModal');

const toggleSidebar = () => {
    if (sidebar && overlay) {
        sidebar.classList.toggle('open');
        overlay.classList.toggle('show');
    }
};

if (hamburger) hamburger.addEventListener('click', toggleSidebar);
if (overlay) overlay.addEventListener('click', toggleSidebar);

[openPairModalBtn, sidebarPairBtn].forEach(btn => {
    if (btn) btn.addEventListener('click', () => {
        if (pairingModal) {
            pairingModal.classList.add('show');
            if (typeof loadDiscoverableDevices === 'function') {
                loadDiscoverableDevices();
            }
        }
        if (sidebar && sidebar.classList.contains('open')) toggleSidebar();
    });
});

if (closePairingModal) closePairingModal.addEventListener('click', () => pairingModal.classList.remove('show'));
window.addEventListener('click', (e) => { if (e.target === pairingModal) pairingModal.classList.remove('show'); });

function checkConnectionState() {
    const badge = document.querySelector('.status-badge');
    const mapLockOverlay = document.getElementById('mapLockOverlay');
    const geofenceCard = document.getElementById("geofenceControlCard");
    const sidebarPairContainer = document.getElementById('sidebarPairContainer');
    const sidebarDeviceInfo = document.getElementById('sidebarDeviceInfo');
    const sidebarDevId = document.getElementById('sidebarDevId');
    const openPairModalBtn = document.getElementById('openPairModalBtn');
    const headerDeviceInfo = document.getElementById('headerDeviceInfo');
    const headerDevId = document.getElementById('headerDevId');

    if (isDevicePaired) {
        if (badge) {
            badge.className = "status-badge glass-panel live";
            badge.innerHTML = '<span class="live-dot"></span> LIVE';
        }
        if (mapLockOverlay) {
            mapLockOverlay.style.opacity = '0';
            setTimeout(() => { mapLockOverlay.style.display = 'none'; }, 500);
        }
        if (geofenceCard) geofenceCard.style.display = "block";
        if (sidebarPairContainer) sidebarPairContainer.style.display = "none";
        if (sidebarDeviceInfo) sidebarDeviceInfo.style.display = "block";
        if (sidebarDevId) sidebarDevId.innerText = currentDeviceId;
        if (openPairModalBtn) openPairModalBtn.style.display = "none";
        if (headerDeviceInfo) headerDeviceInfo.style.display = "flex";
        if (headerDevId) headerDevId.innerText = currentDeviceId;
        startTrackingFirestore();
        loadHistory();
    } else {
        if (badge) {
            badge.className = "status-badge glass-panel disconnected";
            badge.innerHTML = '<span class="live-dot"></span> NO DEVICE CONNECTED';
        }
        if (mapLockOverlay) {
            mapLockOverlay.style.display = 'flex';
            mapLockOverlay.style.opacity = '1';
        }
        if (geofenceCard) geofenceCard.style.display = "none";
        if (sidebarPairContainer) sidebarPairContainer.style.display = "block";
        if (sidebarDeviceInfo) sidebarDeviceInfo.style.display = "none";
        if (openPairModalBtn) openPairModalBtn.style.display = "block";
        if (headerDeviceInfo) headerDeviceInfo.style.display = "none";
        
        // Reset dynamic telemetry UI elements
        const statusEl = document.getElementById('hud-status');
        const devStatusEl = document.getElementById('devStatus');
        if (statusEl) {
            statusEl.innerText = "Offline";
            statusEl.style.color = "var(--text-muted)";
            statusEl.classList.remove("pulse-text");
        }
        if (devStatusEl) {
            devStatusEl.innerText = "Offline";
            devStatusEl.style.color = "var(--text-muted)";
        }
        
        if (document.getElementById('lat-val')) document.getElementById('lat-val').innerText = "--.----";
        if (document.getElementById('lng-val')) document.getElementById('lng-val').innerText = "--.----";
        if (document.getElementById('last-update')) document.getElementById('last-update').innerText = "--:--:--";
        if (document.getElementById('hud-speed')) document.getElementById('hud-speed').innerText = "-- km/h";
        if (document.getElementById('batteryVal')) document.getElementById('batteryVal').innerText = "--%";
        if (document.getElementById('batteryIcon')) document.getElementById('batteryIcon').style.color = "var(--text-muted)";
        
        if (document.getElementById('weather-temp-display')) document.getElementById('weather-temp-display').innerText = "-- °C";
        if (document.getElementById('weather-humidity')) document.getElementById('weather-humidity').innerText = "--%";
        if (document.getElementById('weather-wind')) document.getElementById('weather-wind').innerText = "-- Km/h";
        if (document.getElementById('weather-loc-display')) document.getElementById('weather-loc-display').innerText = "Unknown";

        // Update alerts to default unconnected state
        if (typeof updateSafetyAlertsUI === 'function') {
            updateSafetyAlertsUI(0, 0, false, 0);
        }

        stopTracking();
        stopSirenAlarm();
    }
}

function updateUINames() {
    const childNameDisplay = document.getElementById('childNameDisplay');
    if (childNameDisplay) childNameDisplay.innerText = isDevicePaired ? childName : "None Linked";

    const devHWID = document.getElementById('devHWID');
    if (devHWID && currentDeviceId) devHWID.innerText = currentDeviceId;

    if (marker && isDevicePaired) {
        marker.bindPopup(`<b>${childName}</b> is here.`).openPopup();
    }
    if (liveMarker && isDevicePaired) {
        liveMarker.bindPopup(`<b>${childName}</b> is here.`);
    }
}

// DEVICE PAIRING LOGIC (Modularized Wireless Sync Implementation)
const startPairingBtn = document.getElementById('startPairingBtn');
const deviceIdInput = document.getElementById('deviceIdInput');
const pairingStatus = document.getElementById('pairingStatus');

if (startPairingBtn) {
    startPairingBtn.addEventListener('click', async () => {
        const devId = deviceIdInput.value.trim();
        if (!devId) {
            showPairingStatus("Please enter a valid Device ID.", "#f43f5e");
            return;
        }

        startPairingBtn.disabled = true;
        startPairingBtn.innerHTML = 'Linking... <i class="fas fa-spinner fa-spin"></i>';
        await pairDevice(devId);
        startPairingBtn.disabled = false;
        startPairingBtn.innerText = 'Link Device';
    });
}

async function loadDiscoverableDevices() {
    const list = document.getElementById('discoverableList');
    if (!list) return;
    
    try {
        const q = query(collection(db, "devices"), where("unclaimed", "==", true));
        const snapshot = await getDocs(q);
        
        if (snapshot.empty) {
            list.innerHTML = `<div style="padding: 1rem; text-align: center; font-size: 0.85rem; color: var(--text-muted);">No trackers found nearby.</div>`;
            return;
        }
        
        list.innerHTML = '';
        snapshot.forEach(docSnap => {
            const data = docSnap.data();
            const devId = docSnap.id;
            const displayName = data.childName || data.label || "Discoverable Tracker";
            const btn = document.createElement('button');
            btn.className = 'uiverse-btn';
            btn.style.width = '100%';
            btn.style.height = 'auto';
            btn.style.padding = '10px';
            btn.style.marginBottom = '0.5rem';
            btn.style.background = 'rgba(59, 130, 246, 0.1)';
            btn.style.border = '1px solid var(--primary)';
            btn.style.display = 'flex';
            btn.style.flexDirection = 'column';
            btn.style.alignItems = 'flex-start';
            btn.style.gap = '4px';
            btn.innerHTML = `
                <div style="display: flex; align-items: center; justify-content: space-between; width: 100%;">
                    <span style="color: var(--text-main); font-weight: 800; font-size: 0.95rem;"><i class="fas fa-satellite-dish" style="color: var(--primary);"></i> ${displayName}</span>
                    <span style="color: var(--success); font-size: 0.8rem; font-weight: 700;">Pair <i class="fas fa-arrow-right"></i></span>
                </div>
                <span style="color: var(--text-muted); font-size: 0.75rem; font-family: monospace;">ID: ${devId}</span>
            `;
            btn.onclick = () => {
                const deviceIdInput = document.getElementById('deviceIdInput');
                if (deviceIdInput) deviceIdInput.value = devId;
                const startPairingBtn = document.getElementById('startPairingBtn');
                if (startPairingBtn) startPairingBtn.click();
            };
            list.appendChild(btn);
        });
    } catch (e) {
        list.innerHTML = `<div style="padding: 1rem; text-align: center; font-size: 0.85rem; color: #f43f5e;">Failed to search.</div>`;
    }
}

async function pairDevice(devId) {
    showPairingStatus(`Registering device ${devId} wirelessly...`, "var(--primary)");
    try {
        const deviceRef = doc(db, "devices", devId);
        const docSnap = await getDoc(deviceRef);
        const parentUid = auth.currentUser ? auth.currentUser.uid : "unauthenticated";

        if (!docSnap.exists()) {
            showPairingStatus(`<i class="fas fa-times-circle"></i> Device not found. Power on the tracker first.`, "#f43f5e");
            return;
        }
        
        const data = docSnap.data();
        if (data.owner && data.owner !== parentUid) {
            showPairingStatus(`<i class="fas fa-times-circle"></i> Device is already paired to another account.`, "#f43f5e");
            return;
        }

        if (data.childName) {
            childName = data.childName;
            const cInput = document.getElementById('childNameInput');
            if (cInput) cInput.value = childName;
        }
        
        if (data.parentName) {
            parentName = data.parentName;
            const pInput = document.getElementById('parentNameInput');
            if (pInput) pInput.value = parentName;
        }

        await updateDoc(deviceRef, {
            owner: parentUid,
            parentName: parentName, // Save parentName to device on pair
            unclaimed: false,
            lastUpdate: serverTimestamp()
        });

        showPairingStatus(`<i class="fas fa-check-circle"></i> Device ${devId} Linked Successfully!`, "#10b981");
        isDevicePaired = true;
        currentDeviceId = devId;

        // Turn off camera QR scanner if actively running
        if (typeof stopQrCamera === 'function') stopQrCamera();

        setTimeout(() => {
            pairingModal.classList.remove('show');
            checkConnectionState();
            updateUINames();
        }, 1500);
    } catch (error) {
        console.error("Pairing error:", error);
        showPairingStatus(`<i class="fas fa-times-circle"></i> Wireless link failed.`, "#f43f5e");
    }
}

function showPairingStatus(msg, color) {
    if (pairingStatus) {
        pairingStatus.innerHTML = msg;
        pairingStatus.style.color = color;
        pairingStatus.style.display = 'block';
    }
}

// MAPS & TRACKING
const defaultPos = [9.2648, 76.7870];
let map = L.map('map').setView(defaultPos, 14);
let liveMap = L.map('live-map').setView(defaultPos, 16);

// Define Base Layers
const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© GuardLink Street' });
const satelliteLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: '© GuardLink Satellite' });

const streetLayerLive = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© GuardLink Street' });
const satelliteLayerLive = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: '© GuardLink Satellite' });

const baseMaps = {
    "Street View": streetLayer,
    "Satellite View": satelliteLayer
};

const baseMapsLive = {
    "Street View": streetLayerLive,
    "Satellite View": satelliteLayerLive
};

// Add default layers and controls to maps
streetLayer.addTo(map);
L.control.layers(baseMaps).addTo(map);

streetLayerLive.addTo(liveMap);
L.control.layers(baseMapsLive).addTo(liveMap);

const childIcon = L.divIcon({
    html: '<i class="fas fa-child-reaching child-marker-icon" style="width:40px; height:40px; color: #3b82f6; font-size: 24px; text-shadow: 0 0 10px rgba(59,130,246,0.5);"></i>',
    className: 'custom-div-icon',
    iconSize: [40, 40],
    iconAnchor: [20, 20]
});

let marker = L.marker(defaultPos, { icon: childIcon }).addTo(map);
let liveMarker = L.marker(defaultPos, { icon: childIcon }).addTo(liveMap);

let pathCoordinates = [];
let polyline = L.polyline(pathCoordinates, { color: '#3b82f6', weight: 6, opacity: 0.8, dashArray: '10, 10' }).addTo(liveMap);

// TRACKING CONTROL (Firestore Real-time)
function startTrackingFirestore() {
    stopTracking();
    if (!currentDeviceId) return;

    const deviceRef = doc(db, "devices", currentDeviceId);
    locationUnsubscribe = onSnapshot(deviceRef, (snapshot) => {
        if (snapshot.exists()) {
            const data = snapshot.data();
            updateUIMarker(data);
        }
    });
}

function stopTracking() {
    if (locationUnsubscribe) {
        locationUnsubscribe();
        locationUnsubscribe = null;
    }
}

function updateUIMarker(data) {
    const { lat, lng, lastUpdate, battery, weather } = data;
    if (lat === null || lng === null) return;

    // --- GPS DRIFT FILTERING ---
    // Smooth out coordinate noise when child is stationary (drifts less than 3 meters)
    let newPos = [lat, lng];
    if (lastPos) {
        const driftDist = L.latLng(newPos).distanceTo(L.latLng(lastPos));
        if (driftDist < 3.0) {
            newPos = lastPos;
        }
    }

    const now = Date.now();

    if (document.getElementById('lat-val')) document.getElementById('lat-val').innerText = newPos[0].toFixed(4);
    if (document.getElementById('lng-val')) document.getElementById('lng-val').innerText = newPos[1].toFixed(4);

    const ts = lastUpdate?.toDate ? lastUpdate.toDate() : new Date(lastUpdate);
    const lastUpdateStr = ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (document.getElementById('last-update')) {
        document.getElementById('last-update').innerText = lastUpdateStr;
    }

    // Sync geofence safe zone configurations from the cloud
    syncGeofenceFromCloud(data);

    // Time difference (seconds) since last cellular broadcast
    const timeDiff = (now - ts.getTime()) / 1000;

    // Calculate speed (km/h)
    let speed = 0.0;
    if (lastPos && lastTime) {
        const dist = L.latLng(newPos).distanceTo(L.latLng(lastPos));
        speed = (dist / 1000) / ((now - lastTime) / 1000 / 3600 || 1);
    }
    // Prevent unrealistic speed jumps from GPS jumps
    if (speed > 180.0) speed = 0.0;
    if (document.getElementById('hud-speed')) document.getElementById('hud-speed').innerText = `${speed.toFixed(1)} km/h`;

    // --- REAL-TIME ACTIVE GEOFENCE BREACH CHECKS & AUDIBLE ALARMS ---
    let geofenceBreached = false;
    let currentDistance = 0.0;
    if (geofenceEnabled && geofenceCenter) {
        currentDistance = L.latLng(newPos).distanceTo(L.latLng(geofenceCenter));
        if (currentDistance > geofenceRadius) {
            geofenceBreached = true;
            if (!isAlarmMuted) {
                startSirenAlarm();
                const overlay = document.getElementById("breachAlarmOverlay");
                const overlayMsg = document.getElementById("breachAlarmMsg");
                if (overlay) overlay.style.display = "flex";
                if (overlayMsg) overlayMsg.innerText = `Warning! ${childName} is currently ${Math.round(currentDistance)} meters away (Safe boundary: ${geofenceRadius}m)!`;
            }
        } else {
            // Child is back inside boundary, reset mute and close alarm
            isAlarmMuted = false;
            stopSirenAlarm();
            const overlay = document.getElementById("breachAlarmOverlay");
            if (overlay) overlay.style.display = "none";
        }
    }

    // Render Dynamic Safety Alerts List
    updateSafetyAlertsUI(battery || 0, timeDiff, geofenceBreached, currentDistance);

    // --- TELEMETRY TRI-STATE ENGING LOGIC ---
    const statusEl = document.getElementById('hud-status');
    const devStatusEl = document.getElementById('devStatus');

    let childStatus = "Stationary";
    let childStatusColor = "var(--primary)";

    if (timeDiff > 60) {
        childStatus = "Offline/Delayed";
        childStatusColor = "var(--warning)";
    } else if (speed >= 1.5) {
        childStatus = "Moving";
        childStatusColor = "var(--success)";
    }

    if (statusEl) {
        statusEl.innerText = childStatus === "Offline/Delayed" ? "Delayed" : childStatus;
        statusEl.style.color = childStatusColor;
        
        // Add visual pulse effect if actively moving
        if (childStatus === "Moving") {
            statusEl.classList.add("pulse-text");
        } else {
            statusEl.classList.remove("pulse-text");
        }
    }
    if (devStatusEl) {
        devStatusEl.innerText = childStatus;
        devStatusEl.style.color = childStatusColor;
    }

    // Sync cloud profile settings back to local UI if they changed
    if (data.childName && data.childName !== childName) {
        childName = data.childName;
        updateUINames();
        const cInput = document.getElementById('childNameInput');
        if (cInput) cInput.value = childName;
    }

    if (data.parentName) {
        const pInput = document.getElementById('parentNameInput');
        if (pInput) pInput.value = data.parentName;
    }

    if (data.label) {
        const lInput = document.getElementById('devLabelInput');
        if (lInput) lInput.value = data.label;
    }

    // Update Battery UI
    if (battery !== undefined) {
        const batVal = document.getElementById('batteryVal');
        const batIcon = document.getElementById('batteryIcon');
        if (batVal) batVal.innerText = `${battery}%`;
        if (batIcon) {
            if (battery > 70) batIcon.style.color = "var(--success)";
            else if (battery > 20) batIcon.style.color = "var(--warning)";
            else batIcon.style.color = "var(--danger)";
        }
    }

    // Update Weather UI
    if (weather) {
        if (document.getElementById('weather-temp-display')) document.getElementById('weather-temp-display').innerText = `${weather.temp} °C`;
        if (document.getElementById('weather-humidity')) document.getElementById('weather-humidity').innerText = `${weather.humidity}%`;
        if (document.getElementById('weather-wind')) document.getElementById('weather-wind').innerText = `${weather.wind} Km/h`;
        if (document.getElementById('weather-loc-display')) document.getElementById('weather-loc-display').innerText = "Live Location";
    }

    // Smooth transition Leaflet markers
    marker.setLatLng(newPos);
    liveMarker.setLatLng(newPos);

    if (pathCoordinates.length === 0 ||
        (pathCoordinates[pathCoordinates.length - 1][0] !== newPos[0] || pathCoordinates[pathCoordinates.length - 1][1] !== newPos[1])) {
        pathCoordinates.push(newPos);
        polyline.setLatLngs(pathCoordinates);
    }

    // Auto-Follow Logic
    const followChild = document.getElementById('followChild');
    if (followChild && followChild.checked) {
        if (document.getElementById('live-tracking-view').classList.contains('active')) liveMap.panTo(newPos);
        if (document.getElementById('dashboard-view').classList.contains('active')) map.panTo(newPos);
    }

    lastPos = newPos; lastTime = now;
}

// HISTORY LOGIC
async function loadHistory() {
    if (!currentDeviceId) return;
    const historyRef = collection(db, "devices", currentDeviceId, "history");
    const q = query(historyRef, orderBy("timestamp", "desc"), limit(50));

    const querySnapshot = await getDocs(q);
    const tbody = document.getElementById('historyTableBody');
    
    const historicalPoints = [];
    if (tbody) tbody.innerHTML = '';
    
    querySnapshot.forEach((doc) => {
        const data = doc.data();
        
        if (data.lat && data.lng) {
            // unshift to put oldest points first for sequential path drawing
            historicalPoints.unshift([data.lat, data.lng]);
        }

        if (tbody) {
            const row = document.createElement('tr');
            const ts = data.timestamp?.toDate ? data.timestamp.toDate() : new Date(data.timestamp);
            row.innerHTML = `
                <td>${ts.toLocaleString()}</td>
                <td>${data.lat.toFixed(4)}° N, ${data.lng.toFixed(4)}° E</td>
                <td>± 2.5m</td>
                <td><span style="color: var(--success); font-weight: 800;">Logged</span></td>
                <td>Device Log</td>
            `;
            tbody.appendChild(row);
        }
    });

    // Populate the tracking path on the map with the loaded historical data
    if (pathCoordinates.length === 0 && historicalPoints.length > 0) {
        pathCoordinates = historicalPoints;
        polyline.setLatLngs(pathCoordinates);
        
        // Pan the map to the most recent historical point
        const latestPoint = historicalPoints[historicalPoints.length - 1];
        liveMap.panTo(latestPoint);
        map.panTo(latestPoint);
    }
}

// NAV LOGIC
document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', function () {
        document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
        document.querySelectorAll('.dashboard-view, #live-tracking-view').forEach(v => v.classList.remove('active'));
        this.classList.add('active');
        const viewId = this.getAttribute('data-view');
        const targetView = document.getElementById(viewId);
        if (targetView) targetView.classList.add('active');

        if (viewId === 'live-tracking-view') setTimeout(() => liveMap.invalidateSize(), 300);
        if (viewId === 'dashboard-view') setTimeout(() => map.invalidateSize(), 300);

        const title = this.innerText.trim();
        document.getElementById('view-title').innerText = title === 'Dashboard' ? 'Real-Time Dashboard' : title;
        if (window.innerWidth <= 1024 && sidebar && sidebar.classList.contains('open')) toggleSidebar();
    });
});

// LOGOUT
const logoutBtn = document.getElementById('logoutBtn');
if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
        try {
            await signOut(auth);
            window.location.href = 'index.html';
        } catch (error) {
            console.error("Logout failed:", error);
        }
    });
}

function showNotification(title, message, type = "success") {
    const container = document.getElementById('notification-container');
    if (!container) return;
    const alertDiv = document.createElement('div');
    alertDiv.className = `custom-alert alert-${type}`;

    const colorMap = {
        success: "#66cdaa",
        error: "#ef4444",
        warning: "#f59e0b"
    };
    const color = colorMap[type] || colorMap.success;

    alertDiv.innerHTML = `
        <svg width="16" height="96" xmlns="http://www.w3.org/2000/svg" class="alert-side-svg">
            <path d="M 8 0 Q 4 4.8, 8 9.6 T 8 19.2 Q 4 24, 8 28.8 T 8 38.4 Q 4 43.2, 8 48 T 8 57.6 Q 4 62.4, 8 67.2 T 8 76.8 Q 4 81.6, 8 86.4 T 8 96 L 0 96 L 0 0 Z" fill="${color}" stroke="${color}" stroke-width="2" stroke-linecap="round"></path>
        </svg>
        <div class="alert-content">
            <p class="alert-title">${title}</p>
            <p class="alert-desc">${message}</p>
        </div>
        <button class="alert-close-btn" onclick="this.parentElement.remove()">
            <svg class="w-7 h-7" fill="none" stroke="mediumseagreen" stroke-width="2" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" style="width:28px; height:28px; stroke:${color};">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"></path>
            </svg>
        </button>
    `;

    container.appendChild(alertDiv);
    setTimeout(() => {
        alertDiv.classList.add('fade-out');
        setTimeout(() => alertDiv.remove(), 500);
    }, 5000);
}

// HUD TOGGLE
const hudToggle = document.getElementById('hudToggle');
const trackingHud = document.getElementById('trackingHud');
if (hudToggle && trackingHud) {
    hudToggle.addEventListener('click', () => {
        trackingHud.classList.toggle('collapsed');
        const icon = hudToggle.querySelector('i');
        if (trackingHud.classList.contains('collapsed')) {
            icon.className = 'fas fa-chevron-left';
        } else {
            icon.className = 'fas fa-chevron-right';
        }
    });
}

// CLEAR PATH
const clearPathBtn = document.getElementById('clearPathBtn');
if (clearPathBtn) {
    clearPathBtn.addEventListener('click', () => {
        pathCoordinates = [];
        polyline.setLatLngs([]);
        showNotification("Success", "Path history cleared.");
    });
}

// UPDATE DEVICE INFO
const updateDevBtn = document.getElementById('updateDevBtn');
if (updateDevBtn) {
    updateDevBtn.addEventListener('click', async () => {
        if (!currentDeviceId) {
            showNotification("Error", "No device linked to update.", "error");
            return;
        }

        const deviceRef = doc(db, "devices", currentDeviceId);
        const name = document.getElementById('childNameInput').value.trim();
        const parentNameValue = document.getElementById('parentNameInput').value.trim();
        const label = document.getElementById('devLabelInput').value.trim();

        updateDevBtn.disabled = true;
        updateDevBtn.innerHTML = 'Saving... <i class="fas fa-spinner fa-spin"></i>';

        try {
            await updateDoc(deviceRef, {
                childName: name,
                parentName: parentNameValue,
                label: label,
                lastSettingsUpdate: serverTimestamp()
            });

            // Update local state
            childName = name;
            parentName = parentNameValue;
            updateUINames();

            showNotification("Success", "Settings saved to cloud.");
        } catch (error) {
            console.error("Update failed:", error);
            showNotification("Error", "Failed to save settings.", "error");
        } finally {
            updateDevBtn.disabled = false;
            updateDevBtn.innerHTML = '<span>Update Device Info</span>';
        }
    });
}

// PREMIUM GEOFENCE MAP UI CONTROLLERS
function initGeofenceMapUI() {
    const enableCheckbox = document.getElementById("geofenceEnable");
    const radiusSlider = document.getElementById("geofenceRadiusSlider");
    const radiusVal = document.getElementById("geofenceRadiusVal");
    const setupSection = document.getElementById("geofenceSetupSection");
    const setCenterBtn = document.getElementById("setGeofenceCenterBtn");
    const clearBtn = document.getElementById("clearGeofenceBtn");

    if (!enableCheckbox) return;

    enableCheckbox.addEventListener("change", async (e) => {
        geofenceEnabled = e.target.checked;
        setupSection.style.display = geofenceEnabled ? "flex" : "none";
        
        if (geofenceEnabled) {
            if (!geofenceCenter && lastPos) {
                geofenceCenter = lastPos;
            }
            updateGeofenceMapOverlays();
            showNotification("Geofence Mode Active", "Double click on either map to place your safe zone center coordinate.");
        } else {
            removeGeofenceMapOverlays();
            stopSirenAlarm();
            const overlay = document.getElementById("breachAlarmOverlay");
            if (overlay) overlay.style.display = "none";
        }
        await saveGeofenceToCloud();
    });

    radiusSlider.addEventListener("input", (e) => {
        geofenceRadius = parseInt(e.target.value);
        radiusVal.innerText = `${geofenceRadius} meters`;
        updateGeofenceMapOverlays();
    });
    
    radiusSlider.addEventListener("change", async () => {
        await saveGeofenceToCloud();
    });

    setCenterBtn.addEventListener("click", async () => {
        if (lastPos) {
            geofenceCenter = lastPos;
            updateGeofenceMapOverlays();
            await saveGeofenceToCloud();
            showNotification("Center Aligned", "Safe zone home aligned to child's latest telemetry coordinates.");
        } else {
            showNotification("Error", "No tracking GPS fix established yet.", "error");
        }
    });

    clearBtn.addEventListener("click", async () => {
        geofenceCenter = null;
        removeGeofenceMapOverlays();
        enableCheckbox.checked = false;
        setupSection.style.display = "none";
        geofenceEnabled = false;
        stopSirenAlarm();
        const overlay = document.getElementById("breachAlarmOverlay");
        if (overlay) overlay.style.display = "none";
        await saveGeofenceToCloud();
        showNotification("Geofence Cleared", "Safe zone radius and coordinates wiped.");
    });

    map.on('dblclick', async (e) => {
        if (geofenceEnabled) {
            geofenceCenter = [e.latlng.lat, e.latlng.lng];
            updateGeofenceMapOverlays();
            await saveGeofenceToCloud();
            showNotification("Safe Center Placed", `Zone center set on dashboard map coordinates.`);
        }
    });

    liveMap.on('dblclick', async (e) => {
        if (geofenceEnabled) {
            geofenceCenter = [e.latlng.lat, e.latlng.lng];
            updateGeofenceMapOverlays();
            await saveGeofenceToCloud();
            showNotification("Safe Center Placed", `Zone center set on live map coordinates.`);
        }
    });
}

function updateGeofenceMapOverlays() {
    if (!geofenceCenter) return;

    const options = {
        color: '#ef4444',
        fillColor: '#ef4444',
        fillOpacity: 0.1,
        weight: 1.5,
        dashArray: '6, 12'
    };

    if (geofenceCircleMap) {
        geofenceCircleMap.setLatLng(geofenceCenter);
        geofenceCircleMap.setRadius(geofenceRadius);
    } else {
        geofenceCircleMap = L.circle(geofenceCenter, geofenceRadius, options).addTo(map);
    }

    if (geofenceCircleLive) {
        geofenceCircleLive.setLatLng(geofenceCenter);
        geofenceCircleLive.setRadius(geofenceRadius);
    } else {
        geofenceCircleLive = L.circle(geofenceCenter, geofenceRadius, options).addTo(liveMap);
    }
}

function removeGeofenceMapOverlays() {
    if (geofenceCircleMap) {
        map.removeLayer(geofenceCircleMap);
        geofenceCircleMap = null;
    }
    if (geofenceCircleLive) {
        liveMap.removeLayer(geofenceCircleLive);
        geofenceCircleLive = null;
    }
}

async function saveGeofenceToCloud() {
    if (!currentDeviceId) return;
    try {
        const deviceRef = doc(db, "devices", currentDeviceId);
        await updateDoc(deviceRef, {
            geofenceEnabled,
            geofenceRadius,
            geofenceLat: geofenceCenter ? geofenceCenter[0] : null,
            geofenceLng: geofenceCenter ? geofenceCenter[1] : null
        });
    } catch (e) {
        console.error("Geofence sync failed:", e);
    }
}

function syncGeofenceFromCloud(data) {
    if (data.geofenceEnabled !== undefined) {
        geofenceEnabled = data.geofenceEnabled;
        const enableCheckbox = document.getElementById("geofenceEnable");
        const setupSection = document.getElementById("geofenceSetupSection");
        if (enableCheckbox) enableCheckbox.checked = geofenceEnabled;
        if (setupSection) setupSection.style.display = geofenceEnabled ? "flex" : "none";
    }

    if (data.geofenceRadius !== undefined) {
        geofenceRadius = data.geofenceRadius;
        const radiusSlider = document.getElementById("geofenceRadiusSlider");
        const radiusVal = document.getElementById("geofenceRadiusVal");
        if (radiusSlider) radiusSlider.value = geofenceRadius;
        if (radiusVal) radiusVal.innerText = `${geofenceRadius} meters`;
    }

    if (data.geofenceLat && data.geofenceLng) {
        geofenceCenter = [data.geofenceLat, data.geofenceLng];
        if (geofenceEnabled) {
            updateGeofenceMapOverlays();
        }
    } else {
        geofenceCenter = null;
        removeGeofenceMapOverlays();
    }
}

// SIREN ALARM WEB AUDIO ENGINE
function startSirenAlarm() {
    if (isAlarmMuted || isAlarmPlaying) return;
    try {
        if (!audioCtx) {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (audioCtx.state === 'suspended') {
            audioCtx.resume();
        }

        alarmGain = audioCtx.createGain();
        alarmGain.gain.setValueAtTime(0.4, audioCtx.currentTime);
        alarmGain.connect(audioCtx.destination);

        alarmOscillator = audioCtx.createOscillator();
        alarmOscillator.type = 'sawtooth';
        alarmOscillator.frequency.setValueAtTime(600, audioCtx.currentTime);

        alarmOscillator2 = audioCtx.createOscillator();
        alarmOscillator2.type = 'sine';
        alarmOscillator2.frequency.setValueAtTime(4, audioCtx.currentTime); // Siren LFO rate

        const lfoGain = audioCtx.createGain();
        lfoGain.gain.setValueAtTime(280, audioCtx.currentTime); // Oscillation swing width

        alarmOscillator2.connect(lfoGain);
        lfoGain.connect(alarmOscillator.frequency);

        alarmOscillator.connect(alarmGain);

        alarmOscillator.start();
        alarmOscillator2.start();
        isAlarmPlaying = true;
        console.log("Audio emergency siren synthesizer launched.");
    } catch (e) {
        console.error("Audio LFO generation failed:", e);
    }
}

function stopSirenAlarm() {
    if (!isAlarmPlaying) return;
    try {
        if (alarmOscillator) {
            alarmOscillator.stop();
            alarmOscillator.disconnect();
            alarmOscillator = null;
        }
        if (alarmOscillator2) {
            alarmOscillator2.stop();
            alarmOscillator2.disconnect();
            alarmOscillator2 = null;
        }
        if (alarmGain) {
            alarmGain.disconnect();
            alarmGain = null;
        }
        isAlarmPlaying = false;
        console.log("Siren audio loop dismissed.");
    } catch (e) {
        console.error("Error shutting down audio oscillators:", e);
    }
}

// NATIVE WIRELESS QR SCANNER Integration
let html5QrcodeScanner = null;

function initQrCodeScanner() {
    const toggleBtn = document.getElementById("toggleQrScanBtn");
    const readerDiv = document.getElementById("qrScannerReader");

    if (!toggleBtn) return;

    toggleBtn.addEventListener("click", () => {
        if (readerDiv.style.display === "none") {
            readerDiv.style.display = "block";
            toggleBtn.innerHTML = '<span><i class="fas fa-video-slash"></i> Terminate Scanner</span>';
            startQrCamera();
        } else {
            stopQrCamera();
        }
    });
}

function startQrCamera() {
    const readerDiv = document.getElementById("qrScannerReader");
    readerDiv.innerHTML = "";
    
    html5QrcodeScanner = new Html5Qrcode("qrScannerReader");
    const config = { fps: 12, qrbox: { width: 180, height: 180 } };
    
    html5QrcodeScanner.start(
        { facingMode: "environment" },
        config,
        async (decodedText) => {
            console.log("Mobile barcode scan matches ID:", decodedText);
            stopQrCamera();
            
            const deviceIdInput = document.getElementById("deviceIdInput");
            if (deviceIdInput) {
                deviceIdInput.value = decodedText;
            }
            showNotification("QR Decoded", `Syncing and claim request initiated for ${decodedText}...`);
            await pairDevice(decodedText);
        },
        (errorMessage) => {
            // Keep scan failures silent to avoid logging frame match misses
        }
    ).catch(err => {
        console.error("QR viewport initialization failed:", err);
        showPairingStatus(`<i class="fas fa-exclamation-triangle"></i> Access to mobile camera denied or unavailable.`, "#f43f5e");
        stopQrCamera();
    });
}

function stopQrCamera() {
    const toggleBtn = document.getElementById("toggleQrScanBtn");
    const readerDiv = document.getElementById("qrScannerReader");
    
    if (html5QrcodeScanner) {
        if (html5QrcodeScanner.isScanning) {
            html5QrcodeScanner.stop().then(() => {
                html5QrcodeScanner = null;
                readerDiv.style.display = "none";
                if (toggleBtn) toggleBtn.innerHTML = '<span><i class="fas fa-qrcode"></i> Scan Device QR Code</span>';
            }).catch(e => console.error("Error shutting down HTML5 Scanner:", e));
        } else {
            readerDiv.style.display = "none";
            if (toggleBtn) toggleBtn.innerHTML = '<span><i class="fas fa-qrcode"></i> Scan Device QR Code</span>';
        }
    }
}

// BIND UNCLAIMED ACTIVE DISCOVERY SNAPHOTS
let discoverySnapshot = null;
let discoveryInterval = null;

function renderDiscoveryList() {
    const listContainer = document.getElementById("discoverableList");
    if (!listContainer || !discoverySnapshot) return;

    if (discoverySnapshot.empty) {
        listContainer.innerHTML = `
            <div style="padding: 1.2rem; text-align: center; font-size: 0.85rem; color: var(--text-muted);">
                <i class="fas fa-tower-broadcast" style="color: var(--text-muted); margin-bottom: 8px; display: block; font-size: 1.5rem; animation: pulse 2s infinite;"></i>
                No broadcasting transmitters found nearby. Verify cellular signal and APN config to pair.
            </div>
        `;
        return;
    }

    listContainer.innerHTML = "";
    discoverySnapshot.forEach(docSnapshot => {
        const deviceData = docSnapshot.data();
        const lastActive = deviceData.lastUpdate?.toDate ? deviceData.lastUpdate.toDate() : new Date();
        const timeDiff = Math.round((Date.now() - lastActive.getTime()) / 1000);
        
        // Limit discovery list to transmitters broadcasting in the last 5 minutes (300s)
        if (timeDiff > 300) return;

        const devItem = document.createElement("div");
        devItem.className = "discoverable-item";
        devItem.innerHTML = `
            <div class="discoverable-name">
                <i class="fas fa-wifi" style="color: var(--success); animation: pulse 1.5s infinite;"></i>
                <div>
                    <span style="font-weight: 800;">${deviceData.id}</span>
                    <span style="font-size: 0.75rem; color: var(--text-muted); display: block;">Seen ${timeDiff}s ago</span>
                </div>
            </div>
            <button class="discoverable-btn" data-id="${deviceData.id}">Pair Tracker</button>
        `;
        listContainer.appendChild(devItem);
    });

    if (listContainer.children.length === 0) {
        listContainer.innerHTML = `
            <div style="padding: 1.2rem; text-align: center; font-size: 0.85rem; color: var(--text-muted);">
                Scanning for discoverable active transmitters...
            </div>
        `;
    }

    listContainer.querySelectorAll(".discoverable-btn").forEach(btn => {
        btn.addEventListener("click", async (e) => {
            const idToPair = e.target.getAttribute("data-id");
            e.target.disabled = true;
            e.target.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
            await pairDevice(idToPair);
        });
    });
}

function bindDiscoverableList() {
    const unclaimedQuery = query(collection(db, "devices"), where("unclaimed", "==", true));
    
    onSnapshot(unclaimedQuery, (snapshot) => {
        discoverySnapshot = snapshot;
        renderDiscoveryList();
    });

    // Re-render every 5 seconds to clear out devices that went stale
    if (discoveryInterval) clearInterval(discoveryInterval);
    discoveryInterval = setInterval(renderDiscoveryList, 5000);
}

// DYNAMIC SAFETY ALERTS LIST GENERATOR
function updateSafetyAlertsUI(battery, timeDiff, geofenceBreached, distance) {
    const container = document.getElementById("alertsContainer");
    if (!container) return;

    let alertsHTML = "";

    if (!isDevicePaired) {
        container.innerHTML = `<div class="alert-item" style="opacity: 0.5;"><p>Link your hardware device to active safety features.</p></div>`;
        return;
    }

    // 1. Geofence Breach Active Notification
    if (geofenceEnabled && geofenceCenter && geofenceBreached) {
        alertsHTML += `
            <div class="alert-item safety-alert-card" style="border-left-color: #ef4444 !important; background: rgba(239, 68, 68, 0.05);">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
                    <h5 style="color: #ef4444; font-weight: 800; margin: 0; font-size: 0.95rem;"><i class="fas fa-triangle-exclamation"></i> Safe Zone Breach!</h5>
                    <span style="font-size: 0.7rem; color: white; background: #ef4444; font-weight: 800; padding: 2px 6px; border-radius: 4px;">CRITICAL</span>
                </div>
                <p style="font-size: 0.85rem; color: var(--text-main); margin-bottom: 4px; line-height: 1.4;">${childName} has breached the Geofence boundary!</p>
                <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 600;">Current Distance: ${Math.round(distance)}m (Safe radius limit: ${geofenceRadius}m)</span>
            </div>
        `;
    }

    // 2. Low Battery Active Notification
    if (battery < 20) {
        alertsHTML += `
            <div class="alert-item safety-alert-card warning" style="border-left-color: #f59e0b !important; background: rgba(245, 158, 11, 0.05);">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
                    <h5 style="color: #f59e0b; font-weight: 800; margin: 0; font-size: 0.95rem;"><i class="fas fa-battery-quarter"></i> Low Battery Alert</h5>
                    <span style="font-size: 0.7rem; color: white; background: #f59e0b; font-weight: 800; padding: 2px 6px; border-radius: 4px;">WARNING</span>
                </div>
                <p style="font-size: 0.85rem; color: var(--text-main); margin: 0; line-height: 1.4;">Tracker battery charge has dropped to ${battery}%. Please plug in to ensure uninterrupted logging.</p>
            </div>
        `;
    }

    // 3. Delayed Broadcast Connection Alert
    if (timeDiff > 60) {
        alertsHTML += `
            <div class="alert-item safety-alert-card warning" style="border-left-color: #f59e0b !important; background: rgba(245, 158, 11, 0.05);">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
                    <h5 style="color: #f59e0b; font-weight: 800; margin: 0; font-size: 0.95rem;"><i class="fas fa-signal-lines-slash"></i> Transmission Delay</h5>
                    <span style="font-size: 0.7rem; color: white; background: #f59e0b; font-weight: 800; padding: 2px 6px; border-radius: 4px;">DELAYED</span>
                </div>
                <p style="font-size: 0.85rem; color: var(--text-main); margin: 0; line-height: 1.4;">No cellular update received for ${Math.round(timeDiff)} seconds. The device might be out of range or powered off.</p>
            </div>
        `;
    }

    // Standard All Clear Secured Card
    if (alertsHTML === "") {
        alertsHTML = `
            <div class="alert-item" style="border-left-color: var(--success); background: rgba(16, 185, 129, 0.05); padding: 1.2rem;">
                <h5 style="color: var(--success); font-weight: 800; margin-bottom: 6px; font-size: 0.95rem;"><i class="fas fa-circle-check"></i> Shield Protected</h5>
                <p style="font-size: 0.85rem; color: var(--text-muted); margin: 0; line-height: 1.4;">Wireless link is stable. Geofence boundaries active. Telemetry checks are normal.</p>
            </div>
        `;
    }

    container.innerHTML = alertsHTML;
}

window.addEventListener('load', () => {
    const preloader = document.getElementById('preloader');
    if (preloader) {
        setTimeout(() => {
            preloader.classList.add('hidden');
        }, 1000);
    }

    // Initialize premium mobile wireless and geofencing engines
    initGeofenceMapUI();
    initQrCodeScanner();
    bindDiscoverableList();

    // Breach alarm mute controller
    const muteBtn = document.getElementById("muteAlarmBtn");
    if (muteBtn) {
        muteBtn.addEventListener("click", () => {
            isAlarmMuted = true;
            stopSirenAlarm();
            const overlay = document.getElementById("breachAlarmOverlay");
            if (overlay) overlay.style.display = "none";
            showNotification("Siren Silenced", "Alarm muted. Check child coordinates immediately!", "warning");
        });
    }
});

// UNPAIR DEVICE LOGIC
const unpairBtn = document.getElementById('unpairDeviceBtn');
if (unpairBtn) {
    unpairBtn.addEventListener('click', async () => {
        if (!confirm("Are you sure you want to unpair this device?")) return;

        // Stop real-time Firestore listener first
        stopTracking();

        // Clean up geofence and alarms
        removeGeofenceMapOverlays();
        stopSirenAlarm();
        const breachOverlay = document.getElementById("breachAlarmOverlay");
        if (breachOverlay) breachOverlay.style.display = "none";

        // Release device ownership in Firestore
        if (currentDeviceId) {
            try {
                const deviceRef = doc(db, "devices", currentDeviceId);
                await updateDoc(deviceRef, {
                    owner: null,
                    unclaimed: true
                });
            } catch (e) {
                console.error("Failed to unpair in cloud:", e);
            }
        }

        // Reset local state
        isDevicePaired = false;
        currentDeviceId = "";
        lastPos = null;
        lastTime = null;
        pathCoordinates = [];
        polyline.setLatLngs([]);
        marker.setLatLng(defaultPos);
        liveMarker.setLatLng(defaultPos);
        checkConnectionState();
        updateUINames();
        showNotification("Success", "Device unpaired successfully.");
    });
}

// GET DIRECTIONS LOGIC
const getDirBtn = document.getElementById('getDirectionsBtn');
if (getDirBtn) {
    getDirBtn.addEventListener('click', () => {
        if (!lastPos) {
            showNotification("Error", "No live location data available yet.", "danger");
            return;
        }
        const url = `https://www.google.com/maps/dir/?api=1&destination=${lastPos[0]},${lastPos[1]}`;
        window.open(url, '_blank');
    });
}

// SHARE LOCATION LOGIC
const shareBtn = document.getElementById('shareLocationBtn');
if (shareBtn) {
    shareBtn.addEventListener('click', async () => {
        if (!currentDeviceId) {
            showNotification("Error", "No device paired to share.", "danger");
            return;
        }
        
        shareBtn.disabled = true;
        shareBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generating...';
        
        try {
            // Expires in 1 hour
            const expiresAt = new Date(Date.now() + 60 * 60 * 1000); 
            
            const shareDocRef = await addDoc(collection(db, "shared_links"), {
                deviceId: currentDeviceId,
                expiresAt: expiresAt,
                createdAt: serverTimestamp()
            });
            
            const shareUrl = `${window.location.origin}/share.html?id=${shareDocRef.id}`;
            
            // Show custom alert
            alert(`Shareable Link Generated!\n\nThis link is valid for 1 hour:\n\n${shareUrl}\n\n(Anyone with this link can view the live map)`);
            
            // Attempt to copy to clipboard
            try {
                await navigator.clipboard.writeText(shareUrl);
                showNotification("Success", "Link copied to clipboard!", "success");
            } catch (err) {
                console.log("Clipboard API failed, user must copy manually.");
            }
            
        } catch (e) {
            console.error("Error generating share link:", e);
            showNotification("Error", "Failed to generate link.", "danger");
        } finally {
            shareBtn.disabled = false;
            shareBtn.innerHTML = '<i class="fas fa-share-nodes"></i> Share Location (1 Hr)';
        }
    });
}