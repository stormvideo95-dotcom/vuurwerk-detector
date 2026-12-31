# Vuurwerk Detector 🎆

Phone app (Expo / React Native) that watches the sky through the camera, detects
firework flashes, and beeps — on the phone and on an ESP32-C3 buzzer over BLE.

## What it does
- **Camera watches the sky.** You drag a "sky box" over the part of the screen that
  is sky; only that region is analysed, so streetlights and car headlights don't
  trigger it.
- **Flash detection** (no heavy AI): samples small frames (~700 ms), tracks a rolling
  brightness baseline, and a sudden bright burst inside the box = firework.
- **Sensitivity slider** to tune how big a flash counts.
- **BLE to ESP32-C3** (`react-native-ble-plx`): sends a signal so the buzzer beeps
  "beeep beep".
- **Voice control** (`expo-speech-recognition`): say "start" / "stop" (or "aan" / "uit").
- **Phone beep backup** (`expo-audio` + `expo-haptics`).

All open source.

## Build the APK (EAS)
This app uses native modules (camera, BLE, speech), so it needs a dev/EAS build —
not Expo Go.

```bash
npm install
npx eas-cli build -p android --profile preview
```

`eas.json` is set to output an installable **APK** (not AAB).

## ESP32-C3 firmware
See `firmware/vuurwerk_beeper.ino`. Flash it to an ESP32-C3 with an active buzzer on
GPIO 4 (no resistor needed). It advertises as `VuurwerkBeeper` and beeps when the app
writes to it. UUIDs match `src/ble.js`.

## Project layout
- `App.js` — UI, camera, detection loop, controls
- `src/detect.js` — brightness + spike detection
- `src/ble.js` — BLE connect + beep signal
- `firmware/vuurwerk_beeper.ino` — ESP32-C3 buzzer firmware
