#include <WiFi.h>
#include <WebServer.h>
#include <Preferences.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <time.h>

const char* DEVICE_KEY = "PASTE_ONE_TIME_DEVICE_KEY_HERE";
const char* API_URL = "https://gamezone.nenusoft.com/api/esp32/desired";

// Set these for first-time Wi-Fi; credentials saved through the setup page take priority.
const char* DEFAULT_WIFI_SSID = "WirelessNet";
const char* DEFAULT_WIFI_PASSWORD = "eeeeeeee";

const char* SETUP_AP_SSID = "GameZone-Setup";
const char* SETUP_AP_PASSWORD = "gamezone123";
const uint8_t RELAY_PIN_1 = 22;
const uint8_t RELAY_PIN_2 = 23;
const bool RELAY_ACTIVE_LOW = true;
const unsigned long POLL_INTERVAL_MS = 3000;
const unsigned long WIFI_RETRY_INTERVAL_MS = 15000;

const char ROOT_CA_CERT[] PROGMEM = R"PEM(
-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw
TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh
cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4
WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu
ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY
MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc
h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+
0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U
A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW
T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH
B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC
B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv
KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn
OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn
jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw
qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI
rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV
HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq
hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL
ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ
3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK
NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5
ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur
TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC
jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc
oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq
4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA
mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d
emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=
-----END CERTIFICATE-----
)PEM";

WebServer server(80);
Preferences preferences;
String wifiSsid;
String wifiPassword;
String deviceKey;
bool relayOn = false;
bool clockReady = false;
unsigned long lastPoll = 0;
unsigned long lastWifiAttempt = 0;

void setRelay(bool on) {
  relayOn = on;
  const uint8_t onLevel = RELAY_ACTIVE_LOW ? LOW : HIGH;
  const uint8_t offLevel = RELAY_ACTIVE_LOW ? HIGH : LOW;
  digitalWrite(RELAY_PIN_1, on ? onLevel : offLevel);
  digitalWrite(RELAY_PIN_2, on ? onLevel : offLevel);
  Serial.println(on ? "Station relay ON" : "Station relay OFF");
}

void loadWifiCredentials() {
  preferences.begin("wifi", true);
  wifiSsid = preferences.getString("ssid", "");
  wifiPassword = preferences.getString("pass", "");
  deviceKey = preferences.getString("deviceKey", DEVICE_KEY);
  preferences.end();

  if (wifiSsid.length() == 0) {
    wifiSsid = DEFAULT_WIFI_SSID;
    wifiPassword = DEFAULT_WIFI_PASSWORD;
  }
}

bool isValidDeviceKey(const String& key) {
  if (key.length() < 40 || key.length() > 60) return false;
  for (size_t i = 0; i < key.length(); i++) {
    const char c = key.charAt(i);
    if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
          || (c >= '0' && c <= '9') || c == '_' || c == '-')) {
      return false;
    }
  }
  return true;
}

void saveWifiCredentials(const String& ssid, const String& password, const String& key) {
  preferences.begin("wifi", false);
  preferences.putString("ssid", ssid);
  preferences.putString("pass", password);
  preferences.putString("deviceKey", key);
  preferences.end();
}

const char SETUP_PAGE[] PROGMEM = R"HTML(
<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>GameZone ESP32 Wi-Fi setup</title>
<style>
body{font-family:sans-serif;max-width:420px;margin:24px auto;padding:0 14px}
input,button{box-sizing:border-box;width:100%;padding:12px;margin:7px 0;font-size:16px}
pre{white-space:pre-wrap}
</style></head><body>
<h2>Station Wi-Fi setup</h2>
<p>Enter this station's Wi-Fi and pairing details. The setup hotspot remains available.</p>
<form id="form">
<label>Wi-Fi name (SSID)<input id="ssid" maxlength="32" required></label>
<label>Wi-Fi password<input id="pass" type="password" maxlength="63"></label>
<label>ESP32 pairing key<input id="deviceKey" type="password" minlength="40" maxlength="60" autocomplete="off" required></label>
<button>Save and connect</button></form>
<pre id="result"></pre>
<script>
document.getElementById('form').addEventListener('submit',async e=>{
  e.preventDefault();
  const result=document.getElementById('result');
  result.textContent='Saving...';
  try{
    const response=await fetch('/wifi',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({ssid:document.getElementById('ssid').value,password:document.getElementById('pass').value,deviceKey:document.getElementById('deviceKey').value})});
    result.textContent=await response.text();
  }catch(error){result.textContent='Could not save Wi-Fi settings: '+error;}
});
</script></body></html>
)HTML";

void handleSetup() {
  server.send_P(200, "text/html", SETUP_PAGE);
}

void handleWifiSave() {
  if (!server.hasArg("ssid") || !server.hasArg("deviceKey")) {
    server.send(400, "application/json", "{\"error\":\"Wi-Fi name and device key required\"}");
    return;
  }
  const String ssid = server.arg("ssid");
  const String password = server.arg("password");
  const String key = server.arg("deviceKey");
  if (ssid.length() == 0 || ssid.length() > 32
      || password.length() > 63
      || (password.length() > 0 && password.length() < 8)
      || !isValidDeviceKey(key)) {
    server.send(400, "application/json", "{\"error\":\"Invalid Wi-Fi name, password, or device key\"}");
    return;
  }

  saveWifiCredentials(ssid, password, key);
  server.send(200, "application/json", "{\"saved\":true,\"message\":\"Saved. Restarting ESP32.\"}");
  delay(500);
  ESP.restart();
}

void startWifi() {
  if (wifiSsid.length() == 0 || WiFi.status() == WL_CONNECTED) return;
  lastWifiAttempt = millis();
  WiFi.begin(wifiSsid.c_str(), wifiPassword.c_str());
  Serial.print("Connecting to Wi-Fi: ");
  Serial.println(wifiSsid);
}

void pollDesiredState() {
  const unsigned long now = millis();
  if (WiFi.status() != WL_CONNECTED || !clockReady || now - lastPoll < POLL_INTERVAL_MS) return;
  lastPoll = now;

  WiFiClientSecure client;
  client.setCACert(ROOT_CA_CERT);
  HTTPClient http;
  http.setTimeout(5000);
  if (!http.begin(client, API_URL)) {
    Serial.println("Could not initialize ESP32 API request");
    return;
  }
  http.addHeader("X-Device-Key", deviceKey.c_str());
  const int code = http.GET();
  if (code == 200) {
    String body = http.getString();
    body.trim();
    if (body == "1") setRelay(true);
    else if (body == "0") setRelay(false);
    else Serial.println("Invalid station power response; relay state unchanged");
  } else {
    Serial.print("Station power request failed: ");
    Serial.println(code);
    if (code == 401 || code == 404) setRelay(false);
  }
  http.end();
}

void setup() {
  digitalWrite(RELAY_PIN_1, RELAY_ACTIVE_LOW ? HIGH : LOW);
  digitalWrite(RELAY_PIN_2, RELAY_ACTIVE_LOW ? HIGH : LOW);
  pinMode(RELAY_PIN_1, OUTPUT);
  pinMode(RELAY_PIN_2, OUTPUT);
  setRelay(false);

  Serial.begin(115200);
  delay(300);
  loadWifiCredentials();

  WiFi.persistent(false);
  WiFi.setSleep(false);
  WiFi.mode(WIFI_AP_STA);
  if (!WiFi.softAP(SETUP_AP_SSID, SETUP_AP_PASSWORD)) {
    Serial.println("Could not start setup hotspot");
  } else {
    Serial.print("Setup hotspot: ");
    Serial.print(SETUP_AP_SSID);
    Serial.print("  http://");
    Serial.println(WiFi.softAPIP());
  }

  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  startWifi();

  server.on("/", HTTP_GET, handleSetup);
  server.on("/setup", HTTP_GET, handleSetup);
  server.on("/wifi", HTTP_POST, handleWifiSave);
  server.begin();
}

void loop() {
  server.handleClient();
  const unsigned long now = millis();
  if (WiFi.status() == WL_CONNECTED) {
    if (!clockReady && time(nullptr) > 1700000000) {
      clockReady = true;
      Serial.print("Wi-Fi connected. IP: ");
      Serial.println(WiFi.localIP());
    }
  } else if (wifiSsid.length() > 0 && now - lastWifiAttempt >= WIFI_RETRY_INTERVAL_MS) {
    startWifi();
  }
  pollDesiredState();
}
