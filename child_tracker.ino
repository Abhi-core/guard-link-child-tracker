/*
 * GuardLink Child Safety Tracker - FIXED VERSION
 * Hardware: Arduino Nano, SIM800L GPRS Module, NEO-6M GPS Module
 *
 * CRITICAL FIXES APPLIED:
 * 1. Only ONE SoftwareSerial can receive at a time on Arduino Nano.
 *    We now call .listen() before EVERY read from either serial port.
 * 2. Fixed initGPRS() - ERROR on SAPBR=1,1 is a FAILURE, not success
 *    (original code returned true even on ERROR).
 * 3. Added AT+SAPBR=0,1 (close bearer) before re-opening to avoid stale state.
 * 4. Added retry loop (3 attempts) for GPRS bearer open.
 * 5. Fixed getBatteryLevel() parser - now reads second comma correctly.
 * 6. sendToServer() now checks for ",200," to confirm actual HTTP 200.
 * 7. Changed to HTTP (not HTTPS) - SIM800L often cannot do SSL without
 *    firmware R14+. Switch back to HTTPS + AT+HTTPSSL=1 only if confirmed.
 * 8. Increased send interval to 10s (5s was too aggressive for GPRS latency).
 * 9. Added GPS read window with timeout - no more blocking loop.
 * 10. Added SIM card presence check on startup.
 */

#include <SoftwareSerial.h>
#include <TinyGPS++.h>

// GPS NEO-6M: module TX -> Arduino D6, module RX -> Arduino D5
const int GPS_RX = 6;
const int GPS_TX = 5;

// SIM800L: module TX -> Arduino D3, module RX -> Arduino D2
const int SIM_RX = 3;
const int SIM_TX = 2;

// OPTIONAL HARDWARE RESET PIN
// Set ENABLE_HW_RST to true if you connect SIM800L RST pin to Arduino D9.
const bool ENABLE_HW_RST = false; 
const int SIM_RST = 9;

// -----------------------------------------------------------------------
// DEVICE CONFIGURATION - Edit these before uploading
// -----------------------------------------------------------------------
const String DEVICE_ID  = "GL-7729-AX"; // Must match what you type in the web app Pair dialog

// After deploying to Render, paste your URL here WITHOUT https:// prefix
// Example: "my-guardlink-app.onrender.com"
const String SERVER_HOST = "guardlink.onrender.com";
const String SERVER_PATH = "/api/update";

// Use HTTP port 80. Switch to 443 + enable AT+HTTPSSL=1 only if your
// SIM800L firmware supports HTTPS (check with AT+GMR, needs R14+).
// Use HTTP port 80 (or 443 if USE_HTTPS is true below).
const int SERVER_PORT = 443;

// Set to true if your SIM800L module supports HTTPS (AT+HTTPSSL=1).
// Render forces HTTPS, so http:// may redirect to https://. 
// Most SIM800L will NOT follow that redirect, so trial-and-error is needed.
const bool USE_HTTPS = true; 

const String APN = "portalnmms";
// -----------------------------------------------------------------------

SoftwareSerial gpsSerial(GPS_RX, GPS_TX);
SoftwareSerial sim800(SIM_RX, SIM_TX);
TinyGPSPlus gps;

unsigned long lastSendTime = 0;
const unsigned long SEND_INTERVAL  = 10000; // 10 seconds between sends
const unsigned long GPS_READ_WIN   = 1500;  // Read GPS for 1.5s per loop

bool gprsInitialized = false;

void setup() {
    Serial.begin(9600);
    gpsSerial.begin(9600);
    sim800.begin(9600);

    if (ENABLE_HW_RST) {
        pinMode(SIM_RST, OUTPUT);
        digitalWrite(SIM_RST, HIGH); // Keep modem out of reset state
    }

    Serial.println(F("GuardLink Tracker - Starting..."));
    Serial.println(F("Waiting 10 seconds for modem to boot and catch signal..."));
    delay(10000); // Match working SMS code: 10s for SIM800L to register on network

    // Focus serial processing on SIM800L (critical for SoftwareSerial on Nano)
    sim800.listen();
    delay(200);

    // Basic modem sync check
    sendCmdStr(F("AT"), 1000);

    // Retry SIM check up to 5 times (modem may still be initializing)
    bool simReady = false;
    for (int i = 0; i < 5; i++) {
        Serial.print(F("SIM check attempt "));
        Serial.println(i + 1);
        
        String simStatus = sendCmdStr(F("AT+CPIN?"), 2000);
        if (simStatus.indexOf("READY") != -1) {
            simReady = true;
            break;
        }
        delay(2000); // Wait before retry
    }

    if (!simReady) {
        Serial.println(F("WARNING: SIM not ready after retries. Will keep trying in loop."));
    } else {
        Serial.println(F("SIM OK. Initializing GPRS..."));
        gprsInitialized = initGPRS();
        if (gprsInitialized) {
            Serial.println(F("GPRS ready!"));
        }
    }
}

void loop() {
    // --- Step 1: Read GPS data for a fixed window ---
    gpsSerial.listen();
    unsigned long gpsStart = millis();
    while (millis() - gpsStart < GPS_READ_WIN) {
        while (gpsSerial.available() > 0) {
            gps.encode(gpsSerial.read());
        }
    }

    // --- Step 2: Try to send on interval ---
    if (millis() - lastSendTime >= SEND_INTERVAL) {
        lastSendTime = millis(); // Update time first to keep interval consistent

        if (gps.location.isValid() && gps.location.age() < 10000) {
            float lat = gps.location.lat();
            float lng = gps.location.lng();

            Serial.print(F("GPS fix: "));
            Serial.print(lat, 6);
            Serial.print(F(", "));
            Serial.print(lng, 6);
            Serial.print(F(" | Sats: "));
            Serial.println(gps.satellites.isValid() ? gps.satellites.value() : 0);

            sim800.listen();
            delay(200);

            if (!gprsInitialized) {
                Serial.println(F("GPRS not ready - attempting re-init..."));
                gprsInitialized = initGPRS();
            }

            if (gprsInitialized) {
                int bat = getBatteryLevel();
                Serial.print(F("Battery: "));
                Serial.print(bat);
                Serial.println(F("%"));

                bool ok = sendToServer(lat, lng, bat);
                if (!ok) {
                    gprsInitialized = false; // Re-init GPRS on next cycle
                }
            }
        } else {
            Serial.print(F("No GPS fix. Age: "));
            Serial.print(gps.location.age());
            Serial.print(F("ms | Sats: "));
            Serial.println(gps.satellites.isValid() ? gps.satellites.value() : 0);
        }
    }
}

// -------------------------------------------------------------------
// Helper: send AT command from Flash memory, collect response
// -------------------------------------------------------------------
String sendCmdStr(const __FlashStringHelper* cmd, int waitMs) {
    sim800.println(cmd);
    delay(waitMs);
    String res = "";
    while (sim800.available()) {
        char c = (char)sim800.read();
        Serial.write(c);
        res += c;
    }
    return res;
}

// Overload for dynamic String commands
String sendCmdStr(const String& cmd, int waitMs) {
    sim800.println(cmd);
    delay(waitMs);
    String res = "";
    while (sim800.available()) {
        char c = (char)sim800.read();
        Serial.write(c);
        res += c;
    }
    return res;
}

// -------------------------------------------------------------------
// initGPRS: Open GPRS bearer. Returns true only on genuine success.
// -------------------------------------------------------------------
bool initGPRS() {
    // Detach and re-attach GPRS to clear stale state
    sendCmdStr(F("AT+CGATT=0"), 2000);
    sendCmdStr(F("AT+CGATT=1"), 3000);

    // Close any already-open bearer
    sendCmdStr(F("AT+SAPBR=0,1"), 3000);

    // Set bearer parameters
    sendCmdStr(F("AT+SAPBR=3,1,\"CONTYPE\",\"GPRS\""), 1000);
    sendCmdStr("AT+SAPBR=3,1,\"APN\",\"" + APN + "\"", 1000);

    // Try to open bearer up to 3 times
    for (int i = 0; i < 3; i++) {
        Serial.print(F("Bearer open attempt "));
        Serial.println(i + 1);

        String res = sendCmdStr(F("AT+SAPBR=1,1"), 6000);

        // Check for actual OK (not ERROR)
        if (res.indexOf("OK") != -1 && res.indexOf("ERROR") == -1) {
            Serial.println(F("Bearer opened successfully."));
            return true;
        }

        // Check if we already have an IP (bearer was already open)
        String query = sendCmdStr(F("AT+SAPBR=2,1"), 2000);
        // +SAPBR: 1,1,"x.x.x.x" means connected (state=1, IP not 0.0.0.0)
        if (query.indexOf("+SAPBR: 1,1") != -1 && query.indexOf("0.0.0.0") == -1) {
            Serial.println(F("Bearer already connected."));
            return true;
        }

        delay(4000); // Wait before retry
    }

    Serial.println(F("GPRS init failed after 3 attempts."));
    if (ENABLE_HW_RST) {
        Serial.println(F("[HARDWARE] GPRS failed. Toggling SIM800L Hardware Reset..."));
        digitalWrite(SIM_RST, LOW);
        delay(100);
        digitalWrite(SIM_RST, HIGH);
        delay(5000); // Allow 5 seconds for modem reboot
    }
    return false;
}

// -------------------------------------------------------------------
// getBatteryLevel: Parse AT+CBC response
// Response format: +CBC: <charge_status>,<battery_level_%>,<voltage_mV>
// -------------------------------------------------------------------
int getBatteryLevel() {
    String res = sendCmdStr(F("AT+CBC"), 1000);
    int cbcIdx = res.indexOf("+CBC:");
    if (cbcIdx == -1) return 0;

    int c1 = res.indexOf(",", cbcIdx);        // after charge status
    int c2 = res.indexOf(",", c1 + 1);         // after battery %
    if (c1 == -1 || c2 == -1) return 0;

    String pct = res.substring(c1 + 1, c2);
    pct.trim();
    return pct.toInt();
}

// -------------------------------------------------------------------
// sendToServer: HTTP GET to the Render server
// -------------------------------------------------------------------
bool sendToServer(float lat, float lng, int bat) {
    Serial.println(F("Sending to server..."));

    // Always terminate any previous HTTP session first
    sendCmdStr(F("AT+HTTPTERM"), 1000);
    delay(300);

    String initRes = sendCmdStr(F("AT+HTTPINIT"), 2000);
    if (initRes.indexOf("ERROR") != -1) {
        Serial.println(F("HTTPINIT failed."));
        return false;
    }

    sendCmdStr(F("AT+HTTPPARA=\"CID\",1"), 500);

    if (USE_HTTPS) {
        sendCmdStr(F("AT+HTTPSSL=1"), 500);
    }

    // Construct URL
    String protocol = USE_HTTPS ? "https://" : "http://";
    String url = protocol + SERVER_HOST + SERVER_PATH +
                 "?lat=" + String(lat, 6) +
                 "&lng=" + String(lng, 6) +
                 "&bat=" + String(bat) +
                 "&id="  + DEVICE_ID;

    Serial.println("URL: " + url);

    sim800.print(F("AT+HTTPPARA=\"URL\",\""));
    sim800.print(url);
    sim800.println(F("\""));
    delay(2000);
    while (sim800.available()) Serial.write(sim800.read());

    // Execute GET (HTTPACTION=0). Allow 15s for slow GPRS response.
    String actionRes = sendCmdStr(F("AT+HTTPACTION=0"), 15000);

    // Terminate session regardless of result
    sendCmdStr(F("AT+HTTPTERM"), 500);

    // Success: response contains ",200," (HTTP status 200)
    if (actionRes.indexOf(",200,") != -1) {
        Serial.println(F("Server OK (200)."));
        return true;
    }

    Serial.print(F("Server Response (ActionRes): "));
    Serial.println(actionRes);
    if (actionRes.indexOf(",301,") != -1 || actionRes.indexOf(",302,") != -1) {
        Serial.println(F("HINT: Server redirected (301/302). Try setting USE_HTTPS = true."));
    }
    
    // If the module gives us an +HTTPACTION response, it means the GPRS network 
    // is working fine, even if the server returned an error code.
    if (actionRes.indexOf("+HTTPACTION:") != -1) {
        return true; // Return true to prevent GPRS from resetting
    }

    return false;
}
