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
const unsigned long sendInterval = 15000; // Send every 15 seconds

void setup() {
  Serial.begin(9600);
  gpsSerial.begin(9600);
  sim800.begin(9600);
  
  Serial.println("GuardLink Tracker Initializing...");
  delay(3000); 
  
  initGPRS();
}

void loop() {
  while (gpsSerial.available() > 0) {
    gps.encode(gpsSerial.read());
  }

  if (millis() - lastSendTime > sendInterval) {
    if (gps.location.isValid()) {
      float lat = gps.location.lat();
      float lng = gps.location.lng();
      
      Serial.print("GPS Locked! Lat: "); Serial.print(lat, 6);
      Serial.print(" Lng: "); Serial.println(lng, 6);
      
      int bat = getBatteryLevel();
      sendToServer(lat, lng, bat);
      lastSendTime = millis();
    } else {
      Serial.println("Waiting for GPS fix...");
    }
  }
}

void initGPRS() {
  Serial.println("Initializing GPRS...");
  sendCmd("AT");
  sendCmd("AT+SAPBR=3,1,\"CONTYPE\",\"GPRS\"");
  sendCmd("AT+SAPBR=3,1,\"APN\",\"" + APN + "\"");
  sendCmd("AT+SAPBR=1,1");
}

int getBatteryLevel() {
  sim800.println("AT+CBC");
  delay(500);
  String res = "";
  while (sim800.available()) {
    res += (char)sim800.read();
  }
  int index = res.indexOf(",");
  if (index != -1) {
    int end = res.indexOf(",", index + 1);
    return res.substring(index + 1, end).toInt();
  }
  return 0;
}

void sendToServer(float lat, float lng, int bat) {
  Serial.println("Sending data to server...");
  
  sendCmd("AT+HTTPINIT");
  sendCmd("AT+HTTPPARA=\"CID\",1");
  sendCmd("AT+HTTPSSL=1"); // Enable SSL for HTTPS
  
  String url = SERVER_URL + "/api/update?lat=" + String(lat, 6) + "&lng=" + String(lng, 6) + "&bat=" + String(bat) + "&id=" + DEVICE_ID;
  
  sim800.print("AT+HTTPPARA=\"URL\",\"");
  sim800.print(url);
  sim800.println("\"");
  delay(2000);
  
  sendCmd("AT+HTTPACTION=0");
  delay(5000);
  
  Serial.println("Data transmitted.");
  sendCmd("AT+HTTPTERM");
}

void sendCmd(String cmd) {
  sim800.println(cmd);
  delay(1000);
  while (sim800.available()) {
    Serial.write(sim800.read());
  }
}
