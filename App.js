import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  PanResponder,
  Platform,
  PermissionsAndroid,
  StatusBar,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Haptics from 'expo-haptics';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import Slider from '@react-native-community/slider';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';

import { brightnessInBox, makeDetector } from './src/detect';
import { connectBeeper, sendBeep, disconnect } from './src/ble';

const SAMPLE_MS = 700;

export default function App() {
  const [camPerm, requestCamPerm] = useCameraPermissions();
  const cameraRef = useRef(null);
  const [layout, setLayout] = useState({ width: 0, height: 0 });

  const [running, setRunning] = useState(false);
  const [sensitivity, setSensitivity] = useState(0.5);
  const [count, setCount] = useState(0);
  const [flash, setFlash] = useState(false);
  const [lastBrightness, setLastBrightness] = useState(0);

  const [bleStatus, setBleStatus] = useState('niet verbonden');
  const [voiceOn, setVoiceOn] = useState(false);

  // sky box as fractions of the screen
  const [box, setBox] = useState({ x: 0.1, y: 0.1, w: 0.8, h: 0.4 });
  const boxRef = useRef(box);
  boxRef.current = box;

  // full-screen mode: no box, analyse the whole frame
  const [fullFrame, setFullFrame] = useState(false);
  const fullFrameRef = useRef(fullFrame);
  fullFrameRef.current = fullFrame;

  // camera zoom / lens
  const [zoom, setZoom] = useState(0);
  const [lens, setLens] = useState(undefined);
  const [zoomLabel, setZoomLabel] = useState('1x');
  const lensesRef = useRef([]);

  const onCameraReady = useCallback(async () => {
    try {
      const l = await cameraRef.current?.getAvailableLensesAsync?.();
      if (Array.isArray(l)) lensesRef.current = l;
    } catch (e) {}
  }, []);

  const pickZoom = useCallback((label) => {
    if (label === '0.5x') {
      const l = lensesRef.current || [];
      const uw = l.find((n) => /ultra|0\.5|wide/i.test(String(n)));
      if (uw) setLens(uw);
      else if (l.length > 1) setLens(l[l.length - 1]);
      else setLens(undefined);
      setZoom(0);
    } else if (label === '2x') {
      setLens(undefined);
      setZoom(0.4);
    } else {
      setLens(undefined);
      setZoom(0);
    }
    setZoomLabel(label);
  }, []);

  const deviceRef = useRef(null);
  const detectorRef = useRef(makeDetector());
  const runningRef = useRef(false);
  const busyRef = useRef(false);
  const sensRef = useRef(sensitivity);
  sensRef.current = sensitivity;
  const playerRef = useRef(null);

  // ---------- audio beep ----------
  useEffect(() => {
    (async () => {
      try {
        await setAudioModeAsync({ playsInSilentMode: true });
        playerRef.current = createAudioPlayer(require('./assets/beep.wav'));
      } catch (e) {}
    })();
  }, []);

  const doBeep = useCallback(() => {
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } catch (e) {}
    try {
      const p = playerRef.current;
      if (p) {
        p.seekTo(0);
        p.play();
      }
    } catch (e) {}
  }, []);

  // ---------- firework detected ----------
  const onFirework = useCallback(() => {
    setCount((c) => c + 1);
    setFlash(true);
    setTimeout(() => setFlash(false), 220);
    doBeep();
    sendBeep(deviceRef.current);
  }, [doBeep]);

  // ---------- detection loop ----------
  useEffect(() => {
    if (!running) return;
    let alive = true;
    runningRef.current = true;
    detectorRef.current.reset();

    const tick = async () => {
      if (!alive || busyRef.current || !cameraRef.current) return;
      busyRef.current = true;
      try {
        const photo = await cameraRef.current.takePictureAsync({
          quality: 0,
          skipProcessing: true,
          shutterSound: false,
          base64: false,
        });
        const ctx = ImageManipulator.manipulate(photo.uri);
        ctx.resize({ width: 48 });
        const rendered = await ctx.renderAsync();
        const out = await rendered.saveAsync({
          base64: true,
          compress: 0,
          format: SaveFormat.JPEG,
        });
        const area = fullFrameRef.current
          ? { x: 0, y: 0, w: 1, h: 1 }
          : boxRef.current;
        const b = brightnessInBox(out.base64, area);
        const res = detectorRef.current.push(b, sensRef.current, Date.now());
        if (alive) setLastBrightness(Math.round(res.brightness));
        if (res.fired && alive) onFirework();
      } catch (e) {
        // ignore a dropped frame
      } finally {
        busyRef.current = false;
      }
    };

    const id = setInterval(tick, SAMPLE_MS);
    return () => {
      alive = false;
      runningRef.current = false;
      clearInterval(id);
    };
  }, [running, onFirework]);

  // ---------- voice control ----------
  useSpeechRecognitionEvent('result', (e) => {
    const t = (e.results?.[0]?.transcript || '').toLowerCase();
    if (!t) return;
    if (t.includes('stop') || t.includes('uit')) setRunning(false);
    else if (t.includes('start') || t.includes('aan')) setRunning(true);
  });
  useSpeechRecognitionEvent('end', () => {
    if (voiceOn) {
      try {
        ExpoSpeechRecognitionModule.start({
          lang: 'nl-BE',
          interimResults: true,
          continuous: true,
        });
      } catch (e) {}
    }
  });

  const toggleVoice = useCallback(async () => {
    if (voiceOn) {
      setVoiceOn(false);
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch (e) {}
      return;
    }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) return;
    setVoiceOn(true);
    try {
      ExpoSpeechRecognitionModule.start({
        lang: 'nl-BE',
        interimResults: true,
        continuous: true,
      });
    } catch (e) {}
  }, [voiceOn]);

  // ---------- BLE ----------
  const connectBle = useCallback(async () => {
    if (Platform.OS === 'android') {
      try {
        await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        ]);
      } catch (e) {}
    }
    try {
      const dev = await connectBeeper((s) => setBleStatus(s));
      deviceRef.current = dev;
      setBleStatus('verbonden');
      dev.onDisconnected(() => {
        deviceRef.current = null;
        setBleStatus('niet verbonden');
      });
    } catch (e) {
      setBleStatus(e.message || 'mislukt');
    }
  }, []);

  // ---------- sky box drag / resize ----------
  const moveResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => {
        const { width, height } = layoutRef.current;
        if (!width || !height) return;
        setBox((b) => {
          let nx = b.x + g.dx / width / 8;
          let ny = b.y + g.dy / height / 8;
          nx = Math.max(0, Math.min(1 - b.w, nx));
          ny = Math.max(0, Math.min(1 - b.h, ny));
          return { ...b, x: nx, y: ny };
        });
      },
    })
  ).current;

  const resizeResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => {
        const { width, height } = layoutRef.current;
        if (!width || !height) return;
        setBox((b) => {
          let nw = Math.max(0.15, Math.min(1 - b.x, b.w + g.dx / width / 8));
          let nh = Math.max(0.1, Math.min(1 - b.y, b.h + g.dy / height / 8));
          return { ...b, w: nw, h: nh };
        });
      },
    })
  ).current;

  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // ---------- permission gate ----------
  if (!camPerm) return <View style={styles.black} />;
  if (!camPerm.granted) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Vuurwerk Detector</Text>
        <Text style={styles.sub}>
          De app heeft de camera nodig om de lucht te bekijken.
        </Text>
        <Pressable style={styles.bigBtn} onPress={requestCamPerm}>
          <Text style={styles.bigBtnText}>Camera toestaan</Text>
        </Pressable>
      </View>
    );
  }

  const px = {
    left: box.x * layout.width,
    top: box.y * layout.height,
    width: box.w * layout.width,
    height: box.h * layout.height,
  };

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <View
        style={StyleSheet.absoluteFill}
        onLayout={(e) => setLayout(e.nativeEvent.layout)}
      >
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing="back"
          animateShutter={false}
          enableTorch={false}
          zoom={zoom}
          selectedLens={lens}
          onCameraReady={onCameraReady}
        />

        {/* sky box (hidden in full-screen mode) */}
        {!fullFrame && (
          <View
            style={[styles.box, px, running && styles.boxActive]}
            {...moveResponder.panHandlers}
          >
            <Text style={styles.boxLabel}>lucht</Text>
            <View style={styles.resizeHandle} {...resizeResponder.panHandlers} />
          </View>
        )}

        {/* full-screen frame marker */}
        {fullFrame && (
          <View
            style={[styles.fullFrameEdge, running && styles.fullFrameEdgeActive]}
            pointerEvents="none"
          />
        )}

        {/* flash overlay */}
        {flash && <View style={styles.flashOverlay} pointerEvents="none" />}

        {/* top status */}
        <View style={styles.topBar} pointerEvents="none">
          <Text style={styles.counter}>{count} 🎆</Text>
          <Text style={styles.bright}>licht: {lastBrightness}</Text>
        </View>
      </View>

      {/* controls */}
      <View style={styles.panel}>
        <View style={styles.row}>
          <Pressable
            style={[styles.toggle, running ? styles.stop : styles.start]}
            onPress={() => setRunning((r) => !r)}
          >
            <Text style={styles.toggleText}>
              {running ? 'STOP' : 'START'}
            </Text>
          </Pressable>

          <View style={styles.sliderWrap}>
            <Text style={styles.label}>gevoeligheid</Text>
            <Slider
              minimumValue={0}
              maximumValue={1}
              value={sensitivity}
              onValueChange={setSensitivity}
              minimumTrackTintColor="#ff7a45"
              maximumTrackTintColor="#33415c"
              thumbTintColor="#ff7a45"
            />
          </View>
        </View>

        <View style={styles.row}>
          <Pressable style={styles.smallBtn} onPress={connectBle}>
            <Text style={styles.smallBtnText}>BT: {bleStatus}</Text>
          </Pressable>
          <Pressable
            style={[styles.smallBtn, voiceOn && styles.smallBtnOn]}
            onPress={toggleVoice}
          >
            <Text style={styles.smallBtnText}>
              {voiceOn ? '🎙 stem aan' : '🎙 stem uit'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.row}>
          {['0.5x', '1x', '2x'].map((z) => (
            <Pressable
              key={z}
              style={[styles.zoomBtn, zoomLabel === z && styles.zoomBtnOn]}
              onPress={() => pickZoom(z)}
            >
              <Text style={[styles.zoomBtnText, zoomLabel === z && styles.zoomBtnTextOn]}>
                {z}
              </Text>
            </Pressable>
          ))}
        </View>

        <Pressable
          style={[styles.fullBtn, fullFrame && styles.fullBtnOn]}
          onPress={() => setFullFrame((f) => !f)}
        >
          <Text style={styles.fullBtnText}>
            {fullFrame ? '⛶ Volledig scherm aan — hele beeld' : '⛶ Volledig scherm (geen vak)'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  black: { flex: 1, backgroundColor: '#000' },
  center: {
    flex: 1,
    backgroundColor: '#0b0f1a',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: { color: '#fff', fontSize: 26, fontWeight: '600', marginBottom: 10 },
  sub: { color: '#9fb0c8', fontSize: 15, textAlign: 'center', marginBottom: 24 },
  bigBtn: {
    backgroundColor: '#ff7a45',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 14,
  },
  bigBtnText: { color: '#1a0d06', fontSize: 16, fontWeight: '600' },

  box: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#9fb0c8',
    borderStyle: 'dashed',
    borderRadius: 8,
    justifyContent: 'flex-start',
  },
  boxActive: { borderColor: '#ff7a45', borderStyle: 'solid' },
  boxLabel: {
    color: '#fff',
    fontSize: 12,
    margin: 4,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  resizeHandle: {
    position: 'absolute',
    right: -14,
    bottom: -14,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,122,69,0.9)',
  },
  flashOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(255,170,60,0.35)',
  },
  topBar: {
    position: 'absolute',
    top: 40,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
  },
  counter: { color: '#fff', fontSize: 22, fontWeight: '600' },
  bright: { color: '#9fb0c8', fontSize: 14, marginTop: 8 },

  panel: {
    backgroundColor: '#0b0f1a',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggle: {
    width: 110,
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
  },
  start: { backgroundColor: '#ff7a45' },
  stop: { backgroundColor: '#e24b4a' },
  toggleText: { color: '#1a0d06', fontSize: 18, fontWeight: '700' },
  sliderWrap: { flex: 1 },
  label: { color: '#9fb0c8', fontSize: 13, marginBottom: 2 },
  smallBtn: {
    flex: 1,
    backgroundColor: '#1a2536',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  smallBtnOn: { backgroundColor: '#2a3a28', borderWidth: 1, borderColor: '#5dca75' },
  smallBtnText: { color: '#cdd8e8', fontSize: 14 },
  fullBtn: {
    backgroundColor: '#1a2536',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  fullBtnOn: { backgroundColor: '#3a2a16', borderWidth: 1, borderColor: '#ff7a45' },
  fullBtnText: { color: '#cdd8e8', fontSize: 14 },
  zoomBtn: {
    flex: 1,
    backgroundColor: '#1a2536',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  zoomBtnOn: { backgroundColor: '#ff7a45' },
  zoomBtnText: { color: '#cdd8e8', fontSize: 15, fontWeight: '500' },
  zoomBtnTextOn: { color: '#1a0d06', fontWeight: '700' },
  fullFrameEdge: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 2,
    borderColor: '#9fb0c8',
  },
  fullFrameEdgeActive: { borderColor: '#ff7a45' },
});
