import { BleManager } from 'react-native-ble-plx';
import { Platform } from 'react-native';
import base64 from 'base64-js';

// These UUIDs must match the ESP32-C3 firmware (see /firmware/vuurwerk_beeper.ino)
export const DEVICE_NAME = 'VuurwerkBeeper';
export const SERVICE_UUID = '0000fff0-0000-1000-8000-00805f9b34fb';
export const CHAR_UUID = '0000fff1-0000-1000-8000-00805f9b34fb';

let manager = null;
export function getManager() {
  if (!manager) manager = new BleManager();
  return manager;
}

function encodeByte(n) {
  return base64.fromByteArray(new Uint8Array([n]));
}

// Scan for the beeper and connect. onStatus(stateString) reports progress.
export async function connectBeeper(onStatus) {
  const m = getManager();
  onStatus('zoeken...');

  const device = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      m.stopDeviceScan();
      reject(new Error('Geen zoemer gevonden. Staat de ESP32-C3 aan?'));
    }, 12000);

    m.startDeviceScan([SERVICE_UUID], null, (error, d) => {
      if (error) {
        clearTimeout(timeout);
        m.stopDeviceScan();
        reject(error);
        return;
      }
      if (d && (d.name === DEVICE_NAME || (d.localName === DEVICE_NAME))) {
        clearTimeout(timeout);
        m.stopDeviceScan();
        resolve(d);
      }
    });
  });

  onStatus('verbinden...');
  const connected = await device.connect();
  await connected.discoverAllServicesAndCharacteristics();
  onStatus('verbonden');
  return connected;
}

// Tell the beeper to beep. value: 1 = beep.
export async function sendBeep(device) {
  if (!device) return;
  try {
    await device.writeCharacteristicWithResponseForService(
      SERVICE_UUID,
      CHAR_UUID,
      encodeByte(49)
    );
  } catch (e) {
    // try without response as a fallback
    try {
      await device.writeCharacteristicWithoutResponseForService(
        SERVICE_UUID,
        CHAR_UUID,
        encodeByte(49)
      );
    } catch (_) {}
  }
}

export async function disconnect(device) {
  try {
    if (device) await device.cancelConnection();
  } catch (_) {}
}
