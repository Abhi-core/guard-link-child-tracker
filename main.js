import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut, updateProfile } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import { collection, query, where, onSnapshot, orderBy, limit, doc, getDoc, setDoc, updateDoc, addDoc, getDocs } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";

// GLOBAL STATE
let childName = localStorage.getItem('childName') || "Child";
let parentName = "";
let deviceBattery = 78;
let isDevicePaired = localStorage.getItem('pairedDevice') ? true : false;
let currentDeviceId = localStorage.getItem('pairedDevice') || "";
let locationUnsubscribe = null;
let lastPos = null;
let lastTime = null;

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
onAuthStateChanged(auth, (user) => {
    if (!user) {
        window.location.href = 'parent.html';
    } else {
        parentName = user.displayName || 'Parent';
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
        if (pairingModal) pairingModal.classList.add('show');
        if (sidebar && sidebar.classList.contains('open')) toggleSidebar();
    });
});

if (closePairingModal) closePairingModal.addEventListener('click', () => pairingModal.classList.remove('show'));
window.addEventListener('click', (e) => { if (e.target === pairingModal) pairingModal.classList.remove('show'); });

function checkConnectionState() {
    const badge = document.querySelector('.status-badge');
    const mapLockOverlay = document.getElementById('mapLockOverlay');

    if (isDevicePaired) {
        if (badge) {
            badge.className = "status-badge glass-panel live";
            badge.innerHTML = '<span class="live-dot"></span> LIVE';
        }
        if (mapLockOverlay) {
            mapLockOverlay.style.opacity = '0';
            setTimeout(() => { mapLockOverlay.style.display = 'none'; }, 500);
        }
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
        stopTracking();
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
}

// DEVICE PAIRING LOGIC (Real Firestore Implementation)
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
        showPairingStatus("Registering device on cloud...", "var(--primary)");

        try {
            // Check if device exists or create it
            const deviceRef = doc(db, "devices", devId);
            const docSnap = await getDoc(deviceRef);
            
            if (!docSnap.exists()) {
                // Initialize device in Firestore
                await setDoc(deviceRef, {
                    id: devId,
                    lastUpdate: new Date(),
                    owner: auth.currentUser.uid,
                    status: 'online',
                    lat: null,
                    lng: null
                });
            }

            showPairingStatus(`<i class="fas fa-check-circle"></i> Device ${devId} Paired Successfully!`, "#10b981");
            localStorage.setItem('pairedDevice', devId);
            isDevicePaired = true;
            currentDeviceId = devId;

            setTimeout(() => {
                pairingModal.classList.remove('show');
                checkConnectionState();
                updateUINames();
            }, 1500);
        } catch (error) {
            console.error("Pairing error:", error);
            showPairingStatus(`<i class="fas fa-times-circle"></i> Connection failed.`, "#f43f5e");
        } finally {
            startPairingBtn.disabled = false;
            startPairingBtn.innerText = 'Link Device';
        }
    });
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
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© GuardLink' }).addTo(map);

let liveMap = L.map('live-map').setView(defaultPos, 16);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© GuardLink' }).addTo(liveMap);

const childIcon = L.divIcon({
    html: '<i class="fas fa-child-reaching child-marker-icon" style="width:40px; height:40px; color: #3b82f6; font-size: 24px; text-shadow: 0 0 10px rgba(59,130,246,0.5);"></i>',
    className: 'custom-div-icon',
    iconSize: [40, 40],
    iconAnchor: [20, 20]
});

let marker = L.marker(defaultPos, { icon: childIcon }).addTo(map);
let liveMarker = L.marker(defaultPos, { icon: childIcon }).addTo(liveMap);

let pathCoordinates = [defaultPos];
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
    
    const newPos = [lat, lng];
    const now = Date.now();
    
    if (document.getElementById('lat-val')) document.getElementById('lat-val').innerText = lat.toFixed(4);
    if (document.getElementById('lng-val')) document.getElementById('lng-val').innerText = lng.toFixed(4);
    
    const ts = lastUpdate?.toDate ? lastUpdate.toDate() : new Date(lastUpdate);
    const lastUpdateStr = ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (document.getElementById('last-update')) {
        document.getElementById('last-update').innerText = lastUpdateStr;
    }

    // Status Check (Live vs Delayed)
    const diff = (now - ts.getTime()) / 1000; // seconds
    const statusEl = document.getElementById('hud-status');
    const devStatusEl = document.getElementById('devStatus');
    
    // Sync cloud settings back to local UI if they changed
    if (data.childName && data.childName !== childName) {
        childName = data.childName;
        localStorage.setItem('childName', childName);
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

    if (statusEl) {
        if (diff > 45) { // Increased threshold to 45s for stability
            statusEl.innerText = "Delayed";
            statusEl.style.color = "var(--warning)";
        } else {
            statusEl.innerText = "Active";
            statusEl.style.color = "var(--success)";
        }
    }
    if (devStatusEl) {
        devStatusEl.innerText = diff > 45 ? "Offline/Delayed" : "Online";
        devStatusEl.style.color = diff > 45 ? "var(--warning)" : "var(--success)";
    }

    // Update Battery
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

    // Update Weather
    if (weather) {
        if (document.getElementById('weather-temp-display')) document.getElementById('weather-temp-display').innerText = `${weather.temp} °C`;
        if (document.getElementById('weather-humidity')) document.getElementById('weather-humidity').innerText = `${weather.humidity}%`;
        if (document.getElementById('weather-wind')) document.getElementById('weather-wind').innerText = `${weather.wind} Km/h`;
        if (document.getElementById('weather-loc-display')) document.getElementById('weather-loc-display').innerText = "Live Location";
    }

    // Smooth transition
    marker.setLatLng(newPos);
    liveMarker.setLatLng(newPos);
    
    if (pathCoordinates.length === 0 || 
        (pathCoordinates[pathCoordinates.length-1][0] !== lat || pathCoordinates[pathCoordinates.length-1][1] !== lng)) {
        pathCoordinates.push(newPos);
        polyline.setLatLngs(pathCoordinates);
    }

    let speed = 0.0;
    if (lastPos && lastTime) {
        const dist = marker.getLatLng().distanceTo(L.latLng(lastPos));
        speed = (dist / 1000) / ((now - lastTime) / 1000 / 3600 || 1);
    }
    if (document.getElementById('hud-speed')) document.getElementById('hud-speed').innerText = `${speed.toFixed(1)} km/h`;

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
    const q = query(historyRef, orderBy("timestamp", "desc"), limit(20));
    
    const querySnapshot = await getDocs(q);
    const tbody = document.getElementById('historyTableBody');
    if (!tbody) return;
    
    tbody.innerHTML = '';
    querySnapshot.forEach((doc) => {
        const data = doc.data();
        const row = document.createElement('tr');
        const ts = data.timestamp?.toDate ? data.timestamp.toDate() : new Date(data.timestamp);
        row.innerHTML = `
            <td>${ts.toLocaleString()}</td>
            <td>${data.lat.toFixed(4)}° N, ${data.lng.toFixed(4)}° E</td>
            <td>± 2.5m</td>
            <td><span style="color: var(--success); font-weight: 800;">Logged</span></td>
            <td>Pathanamthitta</td>
        `;
        tbody.appendChild(row);
    });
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
                lastSettingsUpdate: new Date()
            });

            // Update local state
            childName = name;
            parentName = parentNameValue;
            localStorage.setItem('childName', name);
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

window.addEventListener('load', () => {
    const preloader = document.getElementById('preloader');
    if (preloader) {
        setTimeout(() => {
            preloader.classList.add('hidden');
        }, 1000);
    }
});

// UNPAIR DEVICE LOGIC
document.querySelectorAll('p').forEach(p => {
    if (p.textContent.includes("Unpair this device")) {
        p.addEventListener('click', () => {
            localStorage.removeItem('pairedDevice');
            isDevicePaired = false;
            currentDeviceId = "";
            lastPos = null;
            lastTime = null;
            pathCoordinates = [defaultPos];
            polyline.setLatLngs([]);
            marker.setLatLng(defaultPos);
            liveMarker.setLatLng(defaultPos);
            checkConnectionState();
            updateUINames();
            showNotification("Success", "Device unpaired successfully.");
        });
    }
});
