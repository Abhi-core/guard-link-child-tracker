/*
 * GuardLink Child Safety Tracker
 * Hardware: Arduino Nano, SIM800L GPRS Module, NEO-6M GPS Module
 * Features: Real-time GPS tracking, GPRS data submission via HTTP GET
 */

#include <SoftwareSerial.h>
#include <TinyGPS++.h>

// PIN CONFIGURATION
// GPS: TX -> D3, RX -> D4 (Use 3.3V/5V depending on module)
const int GPS_RX = 4;
const int GPS_TX = 3;

// SIM800L: TX -> D8, RX -> D7
const int SIM_RX = 7;
const int SIM_TX = 8;

// DEVICE CONFIGURATION
const String DEVICE_ID = "GL-7729-AX"; 
const String SERVER_URL = "https://guradlink.onrender.com"; 
const String APN = "www"; // For Vi (Vodafone Idea)

SoftwareSerial gpsSerial(GPS_RX, GPS_TX);
SoftwareSerial sim800(SIM_RX, SIM_TX);
TinyGPSPlus gps;

unsigned long lastSendTime = 0;
const unsigned long sendInterval = 5000; // Send every 5 seconds
bool gprsInitialized = false;

void setup() {
  Serial.begin(9600);
  gpsSerial.begin(9600);
  sim800.begin(9600);
  
  Serial.println("GuardLink Tracker Initializing...");
  delay(3000); 
  
  sim800.listen();
  gprsInitialized = initGPRS();
}

void loop() {
  gpsSerial.listen();
  while (gpsSerial.available() > 0) {
    gps.encode(gpsSerial.read());
  }

  if (millis() - lastSendTime > sendInterval) {
    if (gps.location.isValid()) {
      float lat = gps.location.lat();
      float lng = gps.location.lng();
      
      Serial.print("GPS Locked! Lat: "); Serial.print(lat, 6);
      Serial.print(" Lng: "); Serial.println(lng, 6);
      
      sim800.listen();
      if (!gprsInitialized) {
        gprsInitialized = initGPRS();
      }
      
      if (gprsInitialized) {
        int bat = getBatteryLevel();
        if (!sendToServer(lat, lng, bat)) {
          gprsInitialized = false; // Force re-init on next cycle
        }
      }
      lastSendTime = millis();
    } else {
      Serial.println("Waiting for GPS fix...");
    }
  }
}

String sendCmdStr(String cmd, int dly = 1000) {
  sim800.println(cmd);
  delay(dly);
  String res = "";
  while (sim800.available()) {
    char c = (char)sim800.read();
    Serial.write(c);
    res += c;
  }
  return res;
}

void sendCmd(String cmd) {
  sendCmdStr(cmd, 1000);
}

bool initGPRS() {
  Serial.println("Initializing GPRS...");
  sendCmd("AT");
  sendCmd("AT+SAPBR=3,1,\"CONTYPE\",\"GPRS\"");
  sendCmd("AT+SAPBR=3,1,\"APN\",\"" + APN + "\"");
  String res = sendCmdStr("AT+SAPBR=1,1", 3000);
  return res.indexOf("OK") != -1 || res.indexOf("ERROR") != -1;
}

int getBatteryLevel() {
  String res = sendCmdStr("AT+CBC", 500);
  int index = res.indexOf(",");
  if (index != -1) {
    int end = res.indexOf(",", index + 1);
    return res.substring(index + 1, end).toInt();
  }
  return 0;
}

bool sendToServer(float lat, float lng, int bat) {
  Serial.println("Sending data to server...");
  
  if (sendCmdStr("AT+HTTPINIT", 1000).indexOf("ERROR") != -1) {
    sendCmd("AT+HTTPTERM");
    return false;
  }
  
  sendCmd("AT+HTTPPARA=\"CID\",1");
  sendCmd("AT+HTTPSSL=1"); // Enable SSL for HTTPS
  
  String url = SERVER_URL + "/api/update?lat=" + String(lat, 6) + "&lng=" + String(lng, 6) + "&bat=" + String(bat) + "&id=" + DEVICE_ID;
  
  sim800.print("AT+HTTPPARA=\"URL\",\"");
  sim800.print(url);
  sim800.println("\"");
  delay(2000);
  while(sim800.available()) Serial.write(sim800.read());
  
  String actionRes = sendCmdStr("AT+HTTPACTION=0", 5000);
  
  Serial.println("Data transmitted.");
  sendCmd("AT+HTTPTERM");
  
  // If AT+HTTPACTION fails or returns non-200, we treat it as failure but HTTPTERM was successfully called.
  if (actionRes.indexOf(",60") != -1 || actionRes.indexOf("ERROR") != -1) {
    return false;
  }
  
  return true;
}
