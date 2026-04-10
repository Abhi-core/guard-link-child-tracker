require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const admin = require('firebase-admin');

const app = express();
const PORT = process.env.PORT || 3000;

// FIREBASE ADMIN INITIALIZATION
/*
 * IMPORTANT: To use Firestore from the backend, you need a Service Account Key.
 * 1. Go to Firebase Console -> Project Settings -> Service Accounts.
 * 2. Click "Generate new private key" and download the JSON file.
 * 3. Place it in this folder as 'serviceAccountKey.json'.
 */
const serviceAccountPath = './serviceAccountKey.json';
const fs = require('fs');

if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
        let saData = process.env.FIREBASE_SERVICE_ACCOUNT.trim();

        // Remove accidental wrapping quotes if present
        if (saData.startsWith('"') && saData.endsWith('"')) {
            saData = saData.substring(1, saData.length - 1).trim();
        }

        let serviceAccount;
        try {
            // Try to parse directly first (in case it is raw JSON)
            serviceAccount = JSON.parse(saData);
        } catch (e) {
            // If direct parse fails, it's likely Base64. Decode it.
            console.log("Environment variable is not raw JSON, attempting Base64 decode...");
            const decoded = Buffer.from(saData, 'base64').toString('utf8');
            serviceAccount = JSON.parse(decoded);
        }

        // Final cleanup for private keys found in environment variables
        if (serviceAccount.private_key) {
            serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
        }

        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
        });
        console.log("Firebase Admin Initialized successfully.");
    } catch (err) {
        console.error("CRITICAL: Failed to parse FIREBASE_SERVICE_ACCOUNT. Please ensure you have pasted the Base64 string correctly in Render.");
        console.error("Error Detail:", err.message);
    }
} else if (fs.existsSync(serviceAccountPath)) {
    const serviceAccount = require(serviceAccountPath);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
    console.log("Firebase Admin Initialized with Service Account file.");
} else {
    console.warn("WARNING: serviceAccountKey.json or FIREBASE_SERVICE_ACCOUNT env not found. Firestore updates will fail.");
}

const db = admin.firestore?.() || null;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, './')));

const https = require('https');

// Helper to fetch weather from Open-Meteo (Open Source)
async function fetchWeather(lat, lng) {
    return new Promise((resolve) => {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&timezone=auto`;
        https.get(url, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    resolve({
                        temp: json.current.temperature_2m,
                        humidity: json.current.relative_humidity_2m,
                        wind: json.current.wind_speed_10m
                    });
                } catch (e) {
                    console.error("Weather Parse Error:", e);
                    resolve(null);
                }
            });
        }).on('error', (err) => {
            console.error("Weather API Error:", err);
            resolve(null);
        });
    });
}

// Endpoint for Arduino/SIM800L to update location
app.get('/api/update', async (req, res) => {
    // Set CORS headers explicitly so Arduino HTTP GET works
    res.header('Access-Control-Allow-Origin', '*');

    const { lat, lng, id, bat } = req.query;

    if (!lat || !lng || !id) {
        return res.status(400).send('Missing lat/lng/id');
    }

    const latitude = parseFloat(lat);
    const longitude = parseFloat(lng);

    // Validate coordinate ranges
    if (isNaN(latitude) || isNaN(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        return res.status(400).send('Invalid coordinates');
    }

    const battery = parseInt(bat) || 0;
    const timestamp = new Date();

    console.log(`Update from Device ${id}: ${lat}, ${lng}, Battery: ${battery}%`);

    let weatherData = await fetchWeather(latitude, longitude);

    if (db) {
        try {
            const deviceRef = db.collection('devices').doc(id);
            const updateObj = {
                lat: latitude,
                lng: longitude,
                battery: battery,
                lastUpdate: admin.firestore.FieldValue.serverTimestamp(),
                status: 'online'
            };

            if (weatherData) {
                updateObj.weather = weatherData;
            }

            await deviceRef.set(updateObj, { merge: true });

            await deviceRef.collection('history').add({
                lat: latitude,
                lng: longitude,
                battery: battery,
                timestamp: admin.firestore.FieldValue.serverTimestamp()
            });

            return res.status(200).send('OK');
        } catch (error) {
            console.error("Firestore Error:", error);
            return res.status(500).send('Error saving to DB');
        }
    }

    res.status(200).send('OK (Mock Mode)');
});

// Endpoint for frontend to fetch current location (Fallback/Old Polling)
app.get('/api/location/:deviceId', async (req, res) => {
    const { deviceId } = req.params;

    if (db) {
        try {
            const doc = await db.collection('devices').doc(deviceId).get();
            if (!doc.exists) {
                return res.status(404).json({ error: 'Device not found' });
            }
            return res.json(doc.data());
        } catch (error) {
            return res.status(500).json({ error: 'Database error' });
        }
    }

    res.status(503).json({ error: 'Database not initialized' });
});

// Serve the index.html on the root
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});