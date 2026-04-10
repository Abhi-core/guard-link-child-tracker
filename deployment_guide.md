# GuardLink Deployment & Hardware Setup Guide

This guide will help you get your hardware running and your server live on the web using **Render**.

## 1. Hardware Setup (Arduino Nano)

### Library Requirements
Before uploading **[child_tracker.ino](file:///c:/Users/abiji/Downloads/childsafe%20(1)/child_tracker.ino)**, you must install these libraries in the Arduino IDE:
1.  **TinyGPS++**: (Sketch > Include Library > Manage Libraries > Search for "TinyGPSPlus").
2.  **SoftwareSerial**: (Built-in).

### Configuration
In the `.ino` file, make sure to:
- Update `DEVICE_ID` if you want a custom one.
- **Wait** for step 3 to update the `SERVER_URL`.

---

## 2. Firebase Service Account Key
To allow your server to save data to Firestore, follow these steps:
1.  Go to the [Firebase Console](https://console.firebase.google.com/).
2.  Select your project (**guardlink-98543**).
3.  Click the **Gear Icon (⚙️)** > **Project Settings**.
4.  Go to the **Service Accounts** tab.
5.  Click the blue button: **"Generate new private key"**.
6.  This downloads a `.json` file. 
7.  **Rename it** to `serviceAccountKey.json` and place it in your local project folder (`childsafe (1)`).

> [!WARNING]
> **Never commit this file to GitHub!** It contains your secret credentials. Add `serviceAccountKey.json` to your `.gitignore` file.

---

## 3. Deploying to Render

Render hosts your server for free and provides the `SERVER_URL` for your Arduino.

### Step A: Push to GitHub
1.  Create a new private repository on [GitHub](https://github.com).
2.  Upload all your files **EXCEPT** `node_modules` and `serviceAccountKey.json`.
3.  Your `.gitignore` should look like this:
    ```text
    node_modules/
    serviceAccountKey.json
    .env
    ```

### Step B: Create Render Web Service
1.  Log in to [Render.com](https://render.com).
2.  Click **New +** > **Web Service**.
3.  Connect your GitHub repository.
4.  **Settings**:
    - **Runtime**: `Node`
    - **Build Command**: `npm install`
    - **Start Command**: `node server.js`
5.  **Environment Variables**:
    - Click **Advanced** > **Add Environment Variable**.
    - Add `PORT` = `3000`.
    - Since you can't easily upload a JSON file to Render, you should copy the **contents** of your `serviceAccountKey.json` into a new environment variable called `FIREBASE_SERVICE_ACCOUNT` (I will update `server.js` to support this method).

### Step C: Get your URL
Once the deployment is "Live", Render will give you a URL like `https://child-tracker-abc.onrender.com`. 
**Copy this URL and paste it into your `child_tracker.ino` file.**

---

## 4. Final Connection
1.  Upload the updated `.ino` (with the Render URL) to your Arduino.
2.  Open the **Serial Monitor** at 9600 baud.
3.  Once the GPS gets a fix (green blinking light on NEO-6M), it will send data to Render.
4.  Check your dashboard at `your-render-url.com/main.html`!

---

## 5. Firestore Security Rules (Testing Mode)
To allow the frontend to read and display data without complex authentication during testing, set your Firestore Rules in the Firebase Console:

1.  Go to **Firestore Database** > **Rules**.
2.  Paste this code (for testing only!):
    ```javascript
    rules_version = '2';
    service cloud.firestore {
      match /databases/{database}/documents {
        match /{document=**} {
          allow read, write: if true;
        }
      }
    }
    ```
3.  Click **Publish**.

---

## 6. Troubleshooting: Render & HTTPS
Render automatically redirects all `http://` traffic to `https://`. 
- **The Issue**: Most SIM800L modules will not follow this redirect and will report a `301` or `302` error in the Serial Monitor.
- **The Fix**: In `child_tracker.ino`, set `const bool USE_HTTPS = true;`. This enables `AT+HTTPSSL=1` which allows the module to connect directly to the HTTPS endpoint.
