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
        const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
        });
        console.log("Firebase Admin Initialized with Environment Variable.");
    } catch (err) {
        console.error("Error parsing FIREBASE_SERVICE_ACCOUNT env:", err);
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

// Endpoint for Arduino/SIM800L to update location
app.get('/api/update', async (req, res) => {
    const { lat, lng, id } = req.query;
    
    if (!lat || !lng || !id) {
        return res.status(400).send('Missing lat/lng/id');
    }

    const latitude = parseFloat(lat);
    const longitude = parseFloat(lng);
    const timestamp = new Date();

    console.log(`Update from Device ${id}: ${lat}, ${lng}`);

    if (db) {
        try {
            // 1. Update the current state in 'devices' collection
            const deviceRef = db.collection('devices').doc(id);
            await deviceRef.set({
                lat: latitude,
                lng: longitude,
                lastUpdate: timestamp,
                status: 'online'
            }, { merge: true });

            // 2. Add to history sub-collection
            await deviceRef.collection('history').add({
                lat: latitude,
                lng: longitude,
                timestamp: timestamp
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
