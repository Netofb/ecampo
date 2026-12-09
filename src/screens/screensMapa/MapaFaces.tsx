import React, { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Alert, StatusBar, Text, TouchableOpacity, View, Linking } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { faceService } from '../../services/api';
import { Ionicons } from '@expo/vector-icons';

type FeatureCollection = {
  type: 'FeatureCollection';
  features: any[];
};

type MapMessage =
  | { type: 'ready' }
  | { type: 'feature_click'; id?: string | number; nome?: string; lat?: number; lng?: number }
  | { type: 'open_maps'; lat: number; lng: number }
  | { type: 'open_streetview'; lat: number; lng: number }
  | { type: 'error'; message: string };

function openGoogleMaps(lat: number, lng: number) {
  return Linking.openURL(`https://www.google.com/maps?q=${lat},${lng}`);
}

function openStreetView(lat: number, lng: number) {
  return Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`);
}

async function fetchGeoJson(): Promise<FeatureCollection> {
  return await faceService.getMap();
}

function safeJsonForHtml(value: unknown) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function buildLeafletHtml(geojson: FeatureCollection) {
  const geoStr = safeJsonForHtml(geojson);

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0"/>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin=""/>
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.15.4/css/all.min.css" crossorigin="anonymous"/>
  <style>
    html, body { height: 100%; margin: 0; padding: 0; background: #fff; }
    #map { height: 100%; width: 100%; }
    .map-marker { display:flex; align-items:center; justify-content:center; width:30px; height:30px; border:2px solid #fff; border-radius:50% 50% 50% 0; transform:rotate(-45deg); box-shadow:0 3px 7px rgba(20,45,55,.28); }
    .map-marker i { color:#fff; font-size:14px; transform:rotate(45deg); }
    .leaflet-popup-content { margin: 10px 12px; }
    .title { font-weight: 800; margin-bottom: 6px; }
    .sub { opacity: 0.8; margin-bottom: 10px; }
    .btnRow { display:flex; gap:8px; flex-wrap: wrap; }
    .btn {
      padding: 8px 10px;
      border: 1px solid #ddd;
      border-radius: 10px;
      font-weight: 700;
      background: #fff;
      cursor: pointer;
      user-select: none;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
  <script>
    const RN = window.ReactNativeWebView;
    function post(msg) {
      try { RN && RN.postMessage(JSON.stringify(msg)); } catch (e) {}
    }

    const geojson = ${geoStr};
    const map = L.map('map', { zoomControl: false, preferCanvas: true, zoomSnap: 0.5, zoomDelta: 0.5 });
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 120 }).addTo(map);

    const baseOSM = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    });

    baseOSM.addTo(map);

    const layerPolygons = L.layerGroup().addTo(map);
    const layerMarkers = L.layerGroup().addTo(map);

    function pickLatLngFromFeature(f) {
      if (!f || !f.geometry) return null;
      const g = f.geometry;
      if (g.type === "Point" && Array.isArray(g.coordinates)) {
        const lng = g.coordinates[0], lat = g.coordinates[1];
        if (typeof lat === "number" && typeof lng === "number") return { lat, lng };
      }
      if (g.type === "Polygon" && g.coordinates?.[0]?.[0]) {
        const p = g.coordinates[0][0];
        return { lat: p[1], lng: p[0] };
      }
      return null;
    }

    function styleFeature(f) {
      const color = (f.properties && f.properties.color) ? f.properties.color : "#FF9800";
      return { color, weight: 3, fillColor: color, fillOpacity: 0.35 };
    }

    function makePopupHtml(f) {
      const numero = f.properties?.numero ?? "";
      const quarteirao = f.properties?.quarteirao ?? "";
      const ll = pickLatLngFromFeature(f);
      const lat = ll ? ll.lat : null;
      const lng = ll ? ll.lng : null;

      return \`
        <div class="title">🏘️ Face #\${numero}</div>
        <div class="sub">\${quarteirao}</div>
        <div class="btnRow">
          <div class="btn" onclick="window.__openMaps(\${lat}, \${lng})">🗺️ Google Maps</div>
          <div class="btn" onclick="window.__openStreet(\${lat}, \${lng})">🌍 Street View</div>
        </div>
      \`;
    }

    window.__openMaps = (lat, lng) => {
      if (typeof lat !== "number" || typeof lng !== "number") return;
      post({ type: "open_maps", lat, lng });
    };

    window.__openStreet = (lat, lng) => {
      if (typeof lat !== "number" || typeof lng !== "number") return;
      post({ type: "open_streetview", lat, lng });
    };

    function addGeoJson(fc) {
      layerPolygons.clearLayers();
      layerMarkers.clearLayers();

      const polygonLayer = L.geoJSON(fc, {
        filter: (f) => f?.geometry?.type === "Polygon" || f?.geometry?.type === "MultiPolygon",
        style: styleFeature,
        onEachFeature: (f, layer) => {
          layer.on("click", () => {
            const ll = pickLatLngFromFeature(f);
            post({
              type: "feature_click",
              id: f.properties?.id ?? f.id,
              nome: f.properties?.numero ? \`Face #\${f.properties.numero}\` : "",
              lat: ll?.lat,
              lng: ll?.lng
            });
          });
          layer.bindPopup(makePopupHtml(f));
        }
      }).addTo(layerPolygons);

      const pointLayer = L.geoJSON(fc, {
        filter: (f) => f?.geometry?.type === "Point",
        pointToLayer: (f, latlng) => L.marker(latlng, { icon: L.divIcon({ className: "", html: '<div class="map-marker" style="background:#FF9800"><i class="fas fa-road"></i></div>', iconSize: [30, 38], iconAnchor: [15, 38], popupAnchor: [0, -34] }) }),
        onEachFeature: (f, layer) => {
          layer.on("click", () => {
            post({
              type: "feature_click",
              id: f.properties?.id ?? f.id,
              nome: f.properties?.numero ? \`Face #\${f.properties.numero}\` : "",
              lat: layer.getLatLng().lat,
              lng: layer.getLatLng().lng
            });
          });
          layer.bindPopup(makePopupHtml(f));
        }
      }).addTo(layerMarkers);

      const group = L.featureGroup([polygonLayer, pointLayer]);
      try {
        const b = group.getBounds();
        if (b.isValid()) map.fitBounds(b.pad(0.2));
        else map.setView([-8.3797, -35.4508], 13);
      } catch (e) {
        map.setView([-8.3797, -35.4508], 13);
      }
    }

    try {
      addGeoJson(geojson);
      post({ type: "ready" });
    } catch (e) {
      post({ type: "error", message: (e && e.message) ? e.message : "Erro ao renderizar GeoJSON" });
    }
  </script>
</body>
</html>`;
}

const MapaFaces: React.FC = () => {
  const CACHE_KEY = '@ecampo/mapa-faces';
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const webRef = useRef<WebView>(null);
  const [loading, setLoading] = useState(true);
  const [geo, setGeo] = useState<FeatureCollection | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<string>('');

  const html = useMemo(() => {
    if (!geo) return null;
    return buildLeafletHtml(geo);
  }, [geo]);

  const load = useCallback(async () => {
    setLoading(true);
    setSelectedLabel('');
    let hasCachedData = false;
    try {
      const cached = await AsyncStorage.getItem(CACHE_KEY);
      if (cached) {
        setGeo(JSON.parse(cached));
        hasCachedData = true;
      }
      console.log('Fetching faces map...');
      const data = await fetchGeoJson();
      console.log('Faces map loaded:', data);
      setGeo(data);
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch (e: any) {
      console.error('Error loading faces map:', e);
      if (hasCachedData) {
        setSelectedLabel('Modo offline: último mapa disponível');
      } else {
        Alert.alert('Mapa', e?.message ?? 'Falha ao carregar GeoJSON.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onMessage = useCallback(async (ev: WebViewMessageEvent) => {
    let msg: MapMessage | null = null;
    try {
      msg = JSON.parse(ev.nativeEvent.data);
    } catch {
      return;
    }

    if (!msg) return;

    if (msg.type === 'error') {
      Alert.alert('Mapa', msg.message);
      return;
    }

    if (msg.type === 'feature_click') {
      const label = `Selecionado: ${msg.nome ?? msg.id ?? ''}`;
      setSelectedLabel(label);
      return;
    }

    if (msg.type === 'open_maps') {
      await openGoogleMaps(msg.lat, msg.lng);
      return;
    }

    if (msg.type === 'open_streetview') {
      await openStreetView(msg.lat, msg.lng);
      return;
    }
  }, []);

  return (
    <View
      style={{
        flex: 1,
        paddingTop: Math.max(insets.top, StatusBar.currentHeight ?? 0) + 8,
        paddingLeft: insets.left,
        paddingRight: insets.right,
        backgroundColor: colors.background,
      }}
    >
      <View
        style={{
          minHeight: 56,
          paddingHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: colors.card,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={8}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>

        <View style={{ flex: 1, marginLeft: 8, flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="people-outline" size={18} color="#2196F3" style={{ marginRight: 15 }} />
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }} numberOfLines={1}>Mapa de Faces</Text>
            {!!selectedLabel && <Text style={{ fontSize: 11, opacity: 0.8, color: colors.textSecondary }} numberOfLines={1}>{selectedLabel}</Text>}
          </View>
        </View>

        <TouchableOpacity
          onPress={load}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: colors.border }}
          disabled={loading}
        >
          {loading ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="sync-outline" size={18} color="#2196F3" />}
        </TouchableOpacity>
      </View>

      <View style={{ flex: 1 }}>
        {!html ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={{ marginTop: 12, color: colors.textSecondary }}>Carregando mapa...</Text>
          </View>
        ) : (
          <WebView
            ref={webRef}
            originWhitelist={['*']}
            source={{ html }}
            javaScriptEnabled
            domStorageEnabled
            mixedContentMode="always"
            onMessage={onMessage}
            setSupportMultipleWindows={false}
            allowsBackForwardNavigationGestures
          />
        )}
      </View>
    </View>
  );
};

export default MapaFaces;
