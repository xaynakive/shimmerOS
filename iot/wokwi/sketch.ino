// ShimmerOS · Home · smart home node (ESP32, runs in Wokwi)
// Talks to the ShimmerOS Home app over MQTT (broker.hivemq.com)
//   web  -> ESP32 : shimmeros/xayna7i/cmd/<device>    e.g. cmd/living = "on"
//   ESP32 -> web  : shimmeros/xayna7i/state/<device>  e.g. state/door  = "locked"
//   ESP32 -> web  : shimmeros/xayna7i/sensor/<name>   temp, hum, motion

#include <WiFi.h>
#include <PubSubClient.h>
#include <ESP32Servo.h>
#include "DHTesp.h"

const char* WIFI_SSID = "Wokwi-GUEST";   // Wokwi's virtual Wi-Fi
const char* WIFI_PASS = "";
const char* BROKER    = "broker.hivemq.com";
const String BASE     = "shimmeros/xayna7i";

WiFiClient net;
PubSubClient mqtt(net);
DHTesp dht;
Servo curtains, feeder, door;

struct Light { const char* id; int pin; bool on; };
Light lights[] = {
  {"living", 25, false},   // living room lamp
  {"bedroom", 26, false},  // bedroom lamp
  {"fairy", 27, false},    // fairy lights
  {"fan", 14, false}       // ceiling fan (LED stands in for the motor)
};

const int PIR_PIN = 13, DHT_PIN = 15;
const int CURTAIN_PIN = 18, FEEDER_PIN = 19, DOOR_PIN = 21;

bool curtainsOpen = false, doorLocked = true;
int lastMotion = -1;
unsigned long lastSensor = 0;

void pub(const String& dev, const String& val) {
  mqtt.publish((BASE + "/state/" + dev).c_str(), val.c_str(), true);  // retained
}

void publishAll() {
  for (auto &l : lights) pub(l.id, l.on ? "on" : "off");
  pub("curtains", curtainsOpen ? "open" : "closed");
  pub("door", doorLocked ? "locked" : "unlocked");
  pub("feeder", "idle");
}

void onMessage(char* topic, byte* payload, unsigned int len) {
  String t(topic), msg;
  for (unsigned int i = 0; i < len; i++) msg += (char)payload[i];
  String dev = t.substring(t.lastIndexOf('/') + 1);
  Serial.println("cmd " + dev + " = " + msg);

  for (auto &l : lights) {
    if (dev == l.id) {
      l.on = (msg == "on");
      digitalWrite(l.pin, l.on ? HIGH : LOW);
      pub(l.id, l.on ? "on" : "off");
      return;
    }
  }
  if (dev == "curtains") {
    curtainsOpen = (msg == "open");
    curtains.write(curtainsOpen ? 90 : 0);
    pub("curtains", curtainsOpen ? "open" : "closed");
  } else if (dev == "door") {
    doorLocked = (msg == "lock");
    door.write(doorLocked ? 0 : 90);
    pub("door", doorLocked ? "locked" : "unlocked");
  } else if (dev == "feeder") {          // one portion: open, wait, close
    pub("feeder", "dispensing");
    feeder.write(90); delay(700); feeder.write(0);
    pub("feeder", "fed");
  } else if (dev == "sync") {
    publishAll();
  }
}

void connectWiFi() {
  Serial.print("Wi-Fi");
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) { delay(250); Serial.print("."); }
  Serial.println(" connected");
}

void connectMQTT() {
  while (!mqtt.connected()) {
    String id = "shimmeros-esp32-" + String(random(0xffff), HEX);
    Serial.print("MQTT...");
    if (mqtt.connect(id.c_str())) {
      Serial.println(" connected");
      mqtt.subscribe((BASE + "/cmd/#").c_str());
      publishAll();
    } else {
      Serial.println(" retry in 2s");
      delay(2000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  for (auto &l : lights) pinMode(l.pin, OUTPUT);
  pinMode(PIR_PIN, INPUT);
  curtains.attach(CURTAIN_PIN); feeder.attach(FEEDER_PIN); door.attach(DOOR_PIN);
  curtains.write(0); feeder.write(0); door.write(0);
  dht.setup(DHT_PIN, DHTesp::DHT22);
  connectWiFi();
  mqtt.setServer(BROKER, 1883);
  mqtt.setCallback(onMessage);
}

void loop() {
  if (!mqtt.connected()) connectMQTT();
  mqtt.loop();

  int motion = digitalRead(PIR_PIN);     // cat at the door?
  if (motion != lastMotion) {
    lastMotion = motion;
    mqtt.publish((BASE + "/sensor/motion").c_str(), motion ? "1" : "0", true);
  }

  if (millis() - lastSensor > 3000) {    // climate every 3 s
    lastSensor = millis();
    TempAndHumidity d = dht.getTempAndHumidity();
    if (!isnan(d.temperature)) {
      mqtt.publish((BASE + "/sensor/temp").c_str(), String(d.temperature, 1).c_str(), true);
      mqtt.publish((BASE + "/sensor/hum").c_str(), String(d.humidity, 0).c_str(), true);
    }
  }
}
