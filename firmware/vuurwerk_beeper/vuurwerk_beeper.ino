/*
  Vuurwerk Beeper - ESP32-C3
  Receives a BLE write from the Vuurwerk Detector phone app and beeps a buzzer.

  Wiring (no resistor needed with an active buzzer):
    Active buzzer (+)  ->  GPIO 4
    Active buzzer (-)  ->  GND

  Board: "ESP32C3 Dev Module" in Arduino IDE (ESP32 core by Espressif).
  Uses the built-in BLE (NimBLE-compatible) stack.

  BLE UUIDs must match the phone app (src/ble.js):
    Service        0000fff0-0000-1000-8000-00805f9b34fb
    Characteristic 0000fff1-0000-1000-8000-00805f9b34fb
*/

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#define BUZZER_PIN 4
#define DEVICE_NAME "VuurwerkBeeper"
#define SERVICE_UUID "0000fff0-0000-1000-8000-00805f9b34fb"
#define CHAR_UUID    "0000fff1-0000-1000-8000-00805f9b34fb"

volatile bool beepRequested = false;

void beepPattern() {
  // "beeeep beep"
  digitalWrite(BUZZER_PIN, HIGH);
  delay(350);
  digitalWrite(BUZZER_PIN, LOW);
  delay(120);
  digitalWrite(BUZZER_PIN, HIGH);
  delay(150);
  digitalWrite(BUZZER_PIN, LOW);
}

class CharCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) {
    std::string v = c->getValue();
    if (v.length() > 0) {
      beepRequested = true;  // beep in loop(), not inside the BLE callback
    }
  }
};

void setup() {
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);

  BLEDevice::init(DEVICE_NAME);
  BLEServer *server = BLEDevice::createServer();
  BLEService *service = server->createService(SERVICE_UUID);

  BLECharacteristic *ch = service->createCharacteristic(
      CHAR_UUID,
      BLECharacteristic::PROPERTY_WRITE |
      BLECharacteristic::PROPERTY_WRITE_NR);
  ch->setCallbacks(new CharCallbacks());

  service->start();

  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();

  // two short beeps at boot = ready
  beepPattern();
}

void loop() {
  if (beepRequested) {
    beepRequested = false;
    beepPattern();
  }
  delay(20);
}
