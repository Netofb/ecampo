// src/screens/CadastroQuarteirao.tsx - COM PAGINAÇÃO, BUSCA E MAPA
import React, { useState, useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  Alert,
  Dimensions,
  StatusBar,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { quarteiraoService, localidadeService, zonaService } from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import QuarteiraoMapWebView, { MapPolygonData, QuarteiraoMapHandle } from '../../components/QuarteiraoMapWebView';
import { openDatabase } from '../../storage/db';
import { quarteiraoLocalRepo } from '../../repos/quarteiraoLocalRepo';

const { width } = Dimensions.get('window');
const LOCALIDADES_ZONAS_CACHE_KEY = '@ecampo/cadastro-quarteirao-opcoes';

// Tipos de dados
interface Quarteirao {
  id: string;
  numero: number;
  nome: string;
  localidade: string;
  zona: string;
  status: 'Ativo' | 'Inativo';
  area: number;
  latitude?: number;
  longitude?: number;
  geojson?: object | null;
  data_cadastro: string;
  descricao?: string;
  total_producoes?: number;
}

const CadastroQuarteirao: React.FC = () => {
  const insets = useSafeAreaInsets();
  const PAGE_SIZE = 20;
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const [modalVisible, setModalVisible] = useState(false);
  const [editando, setEditando] = useState(false);
  const [quarteiraoEditando, setQuarteiraoEditando] = useState<Quarteirao | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busca, setBusca] = useState('');
  
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  
  // Dados do formulário
  const [formData, setFormData] = useState({
    numero: '',
    nome: '',
    localidade: '',
    zona: '',
    area: '',
    status: 'Ativo' as 'Ativo' | 'Inativo',
    descricao: '',
  });

  const [quarteiroes, setQuarteiroes] = useState<Quarteirao[]>([]);
  const [expandedQuarteiroes, setExpandedQuarteiroes] = useState<Record<string, boolean>>({});
  const [localidades, setLocalidades] = useState<any[]>([]);
  const [zonas, setZonas] = useState<any[]>([]);
  const [seletorAberto, setSeletorAberto] = useState<'localidade' | 'zona' | null>(null);
  
  const [loading, setLoading] = useState(true);
  const [tabelaExiste, setTabelaExiste] = useState(true);

  // Mapa
  const mapRef = useRef<QuarteiraoMapHandle>(null);
  const modalScrollRef = useRef<ScrollView>(null);
  const [mapData, setMapData] = useState<MapPolygonData | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const lastSavedEditRef = useRef<string | null>(null);
  const originalEditRef = useRef<{ formData: typeof formData; mapData: MapPolygonData | null; quarteirao: Quarteirao } | null>(null);

  const parseGeojson = (value: unknown): object | null => {
    if (!value) return null;
    if (typeof value === 'object') return value as object;
    if (typeof value !== 'string') return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };

  const getGeojsonCenter = (geojson: object | null) => {
    if (!geojson) return null;
    const points: number[][] = [];
    const collect = (value: unknown) => {
      if (!Array.isArray(value)) return;
      if (typeof value[0] === 'number' && typeof value[1] === 'number') {
        points.push(value);
        return;
      }
      value.forEach(collect);
    };
    collect((geojson as any).geometry?.coordinates || (geojson as any).coordinates);
    if (points.length === 0) return null;
    return {
      lat: points.reduce((sum, point) => sum + point[1], 0) / points.length,
      lng: points.reduce((sum, point) => sum + point[0], 0) / points.length,
    };
  };

  // Filtra quarteirões por busca
  const quarteiroesFiltrados = quarteiroes.filter(quarteirao =>
    (quarteirao.nome || '').toLowerCase().includes(busca.toLowerCase()) ||
    (quarteirao.localidade || '').toLowerCase().includes(busca.toLowerCase()) ||
    (quarteirao.zona || '').toLowerCase().includes(busca.toLowerCase())
  );

  const totalItens = quarteiroesFiltrados.length;
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [busca]);
  const quarteiroesVisiveis = quarteiroesFiltrados.slice(0, visibleCount);

  useEffect(() => {
    if (!modalVisible || !editando || !quarteiraoEditando || !mapData) return;
    const snapshot = JSON.stringify({ formData, mapData });
    if (lastSavedEditRef.current === null) {
      lastSavedEditRef.current = snapshot;
      return;
    }
    if (snapshot === lastSavedEditRef.current) return;

    setAutoSaveStatus('saving');
    const timeout = setTimeout(async () => {
      const localidadeSelecionada = localidades.find(item => item.nome_localidade === formData.localidade);
      const zonaSelecionada = zonas.find(item => item.nome_zona === formData.zona);
      const geoPayload = {
        poligono_geojson: mapData.geojson,
        latitude: mapData.centroid.lat,
        longitude: mapData.centroid.lng,
        cor_poligono: '#4CAF50',
      };
      try {
        if (Number.isNaN(Number(quarteiraoEditando.id))) {
          await openDatabase();
          await quarteiraoLocalRepo.updateLocal(quarteiraoEditando.id, {
            nome: formData.nome,
            numero: Number.parseInt(formData.numero, 10),
            localidade_nome: formData.localidade,
            zona_nome: formData.zona,
            status: formData.status,
            area_m2: mapData.area_m2,
            ...geoPayload,
          });
        } else {
          await quarteiraoService.update(Number(quarteiraoEditando.id), {
            nome: formData.nome,
            numero: Number.parseInt(formData.numero, 10),
            id_localidade: localidadeSelecionada?.id_localidade,
            id_zona: zonaSelecionada?.id_zona,
            status: formData.status,
            ...geoPayload,
          });
        }
        lastSavedEditRef.current = snapshot;
        setAutoSaveStatus('saved');
      } catch {
        setAutoSaveStatus('error');
      }
    }, 700);
    return () => clearTimeout(timeout);
  }, [modalVisible, editando, quarteiraoEditando, formData, mapData, localidades, zonas]);

  // Carregar quarteirões usando a nova API
  const carregarQuarteiroes = async () => {
    try {
      setLoading(true);
      const [data, mapResponse] = await Promise.all([
        quarteiraoService.list(),
        quarteiraoService.map().catch(() => ({ features: [] })),
      ]);
      const mapFeatures = Array.isArray(mapResponse?.features) ? mapResponse.features : [];
      
      const quarteiroesMapeados = data.map((q: any) => {
        const mapFeaturesForQuarteirao = mapFeatures.filter(
          (feature: any) => String(feature.properties?.id) === String(q.id_quadra)
        );
        const polygonFeature = mapFeaturesForQuarteirao.find(
          (feature: any) => feature.geometry?.type !== 'Point'
        );
        const pointFeature = mapFeaturesForQuarteirao.find(
          (feature: any) => feature.geometry?.type === 'Point'
        );
        const geojson = parseGeojson(q.poligono_geojson || q.geojson) || polygonFeature || null;
        const geoCenter = getGeojsonCenter(geojson);
        const storedLatitude = Number(q.latitude_quadra);
        const storedLongitude = Number(q.longitude_quadra);
        const mapLatitude = Number(pointFeature?.geometry?.coordinates?.[1]);
        const mapLongitude = Number(pointFeature?.geometry?.coordinates?.[0]);
        const latitude = Number.isFinite(storedLatitude) && storedLatitude !== 0
          ? storedLatitude
          : geoCenter?.lat ?? (Number.isFinite(mapLatitude) ? mapLatitude : undefined);
        const longitude = Number.isFinite(storedLongitude) && storedLongitude !== 0
          ? storedLongitude
          : geoCenter?.lng ?? (Number.isFinite(mapLongitude) ? mapLongitude : undefined);

        return {
          id: q.id_quadra?.toString() || q.id?.toString(),
          numero: q.numero_quadra || q.numero,
          nome: q.nome_quadra || q.nome || 'Sem nome',
          localidade: q.nome_localidade || 'N/A',
          zona: q.nome_zona || 'N/A',
          status: q.status || 'Ativo',
          area: Number(q.area_m2) > 0 ? Number(q.area_m2) / 10000 : Number(q.area) || 0,
          latitude,
          longitude,
          geojson,
          data_cadastro: new Date().toISOString(),
          descricao: '',
          total_producoes: parseInt(q.total_producoes) || 0,
        };
      });
      
      setQuarteiroes(quarteiroesMapeados);
      setTabelaExiste(true);
      setVisibleCount(PAGE_SIZE);
      
    } catch (error: any) {
      try {
        await openDatabase();
        const locais = await quarteiraoLocalRepo.list();
        setQuarteiroes(locais.map((item: any) => {
          const data = item.data || {};
          return {
            id: item.local_id,
            numero: Number(data.numero ?? data.numero_quadra ?? 0),
            nome: data.nome ?? data.nome_quadra ?? 'Sem nome',
            localidade: data.localidade_nome ?? data.localidade ?? 'N/A',
            zona: data.zona_nome ?? data.zona ?? 'N/A',
            status: data.status || 'Ativo',
            area: Number(data.area_m2 || 0) / 10000,
            latitude: Number(data.latitude),
            longitude: Number(data.longitude),
            geojson: data.poligono_geojson || data.geojson || null,
            data_cadastro: item.updated_at,
            descricao: data.descricao || '',
            total_producoes: 0,
          };
        }));
        setTabelaExiste(true);
      } catch {
        setQuarteiroes([]);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Carregar localidades e zonas
  const carregarLocalidadesEZonas = async (): Promise<{ localidades: any[]; zonas: any[] }> => {
    try {
      const [localidadesData, zonasData] = await Promise.all([
        localidadeService.list(),
        zonaService.list()
      ]);
      setLocalidades(localidadesData);
      setZonas(zonasData);
      await AsyncStorage.setItem(LOCALIDADES_ZONAS_CACHE_KEY, JSON.stringify({ localidades: localidadesData, zonas: zonasData }));
      return { localidades: localidadesData, zonas: zonasData };
    } catch (error) {
      try {
        const cached = await AsyncStorage.getItem(LOCALIDADES_ZONAS_CACHE_KEY);
        if (!cached) return { localidades: [], zonas: [] };
        const data = JSON.parse(cached);
        const cachedLocalidades = Array.isArray(data.localidades) ? data.localidades : [];
        const cachedZonas = Array.isArray(data.zonas) ? data.zonas : [];
        setLocalidades(cachedLocalidades);
        setZonas(cachedZonas);
        return { localidades: cachedLocalidades, zonas: cachedZonas };
      } catch {
        // Mantém os campos vazios quando não há cache disponível.
        return { localidades: [], zonas: [] };
      }
    }
  };

  // Carregar dados inicial
  useEffect(() => {
    carregarQuarteiroes();
  }, []);

  // Pull to refresh
  const onRefresh = () => {
    setRefreshing(true);
    carregarQuarteiroes();
  };

  // Detectar localização e enviar para o mapa
  const detectarLocalizacao = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permissão negada', 'Habilite a localização nas configurações do dispositivo.');
      return;
    }
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    mapRef.current?.setCenter(loc.coords.latitude, loc.coords.longitude, 17);
  };

  // Função para abrir modal de cadastro
  const abrirModalCadastro = async () => {
    lastSavedEditRef.current = null;
    originalEditRef.current = null;
    setAutoSaveStatus('saved');
    setEditando(false);
    setQuarteiraoEditando(null);
    setMapData(null);
    setMapReady(false);
    
    // Carrega localidades e zonas apenas quando abrir o modal
    const opcoes = localidades.length > 0 && zonas.length > 0
      ? { localidades, zonas }
      : await carregarLocalidadesEZonas();
    
    setFormData({
      numero: '',
      nome: '',
      localidade: opcoes.localidades.length > 0 ? opcoes.localidades[0].nome_localidade : '',
      zona: opcoes.zonas.length > 0 ? opcoes.zonas[0].nome_zona : '',
      area: '',
      status: 'Ativo',
      descricao: '',
    });
    setModalVisible(true);
  };

  // Função para abrir modal de edição
  const abrirModalEdicao = async (quarteirao: Quarteirao) => {
    lastSavedEditRef.current = null;
    setAutoSaveStatus('saved');
    setEditando(true);
    setQuarteiraoEditando(quarteirao);
    setMapReady(false);
    // Restaura geojson salvo se existir
    const savedGeojson = quarteirao.geojson || null;
    setMapData(savedGeojson ? {
      geojson: savedGeojson,
      centroid: {
        lat: quarteirao.latitude ?? 0,
        lng: quarteirao.longitude ?? 0,
      },
      bounds: [[0, 0], [0, 0]],
      area_m2: quarteirao.area * 10000,
    } : null);
    
    // Carrega localidades e zonas apenas quando abrir o modal
    if (localidades.length === 0 || zonas.length === 0) {
      await carregarLocalidadesEZonas();
    }
    
    const initialFormData = {
      numero: quarteirao.numero.toString(),
      nome: quarteirao.nome,
      localidade: quarteirao.localidade,
      zona: quarteirao.zona,
      area: quarteirao.area.toString(),
      status: quarteirao.status,
      descricao: quarteirao.descricao || '',
    };
    const initialMapData = savedGeojson ? {
      geojson: savedGeojson,
      centroid: { lat: quarteirao.latitude ?? 0, lng: quarteirao.longitude ?? 0 },
      bounds: [[0, 0], [0, 0]] as [[number, number], [number, number]],
      area_m2: quarteirao.area * 10000,
    } : null;
    originalEditRef.current = { formData: initialFormData, mapData: initialMapData, quarteirao };
    setFormData(initialFormData);
    setModalVisible(true);
  };

  const cancelarAtualizacao = async () => {
    const original = originalEditRef.current;
    if (!original || !mapData) {
      setModalVisible(false);
      return;
    }
    setAutoSaveStatus('saving');
    try {
      const localidadeSelecionada = localidades.find(item => item.nome_localidade === original.formData.localidade);
      const zonaSelecionada = zonas.find(item => item.nome_zona === original.formData.zona);
      const geoPayload = {
        poligono_geojson: original.mapData?.geojson,
        latitude: original.mapData?.centroid.lat,
        longitude: original.mapData?.centroid.lng,
        cor_poligono: '#4CAF50',
      };
      if (Number.isNaN(Number(original.quarteirao.id))) {
        await openDatabase();
        await quarteiraoLocalRepo.updateLocal(original.quarteirao.id, {
          nome: original.formData.nome,
          numero: Number.parseInt(original.formData.numero, 10),
          localidade_nome: original.formData.localidade,
          zona_nome: original.formData.zona,
          status: original.formData.status,
          area_m2: original.mapData?.area_m2,
          ...geoPayload,
        });
      } else {
        await quarteiraoService.update(Number(original.quarteirao.id), {
          nome: original.formData.nome,
          numero: Number.parseInt(original.formData.numero, 10),
          id_localidade: localidadeSelecionada?.id_localidade,
          id_zona: zonaSelecionada?.id_zona,
          status: original.formData.status,
          ...geoPayload,
        });
      }
      lastSavedEditRef.current = JSON.stringify({ formData: original.formData, mapData: original.mapData });
      setFormData(original.formData);
      setMapData(original.mapData);
      setAutoSaveStatus('saved');
      setModalVisible(false);
    } catch {
      setAutoSaveStatus('error');
      Alert.alert('Erro', 'Não foi possível cancelar a atualização e restaurar os dados originais.');
    }
  };

  // Função para salvar quarteirão
  const salvarQuarteirao = async () => {
    if (!formData.numero || !formData.nome || !formData.localidade || !formData.zona) {
      Alert.alert('⚠️ Atenção', 'Preencha todos os campos obrigatórios (número, nome, localidade e zona)');
      return;
    }

    if (!mapData) {
      Alert.alert(
        '⚠️ Polígono não desenhado',
        'Desenhe o polígono do quarteirão no mapa antes de salvar.',
        [{ text: 'OK' }]
      );
      return;
    }

    const localidadeSelecionada = localidades.find(
      (localidade) => localidade.nome_localidade === formData.localidade
    );
    const zonaSelecionada = zonas.find(
      (zona) => zona.nome_zona === formData.zona
    );
    const geoPayload = {
      poligono_geojson: mapData.geojson,
      latitude: mapData.centroid.lat,
      longitude: mapData.centroid.lng,
      cor_poligono: '#4CAF50',
    };

    try {
      if (editando && quarteiraoEditando) {
        // Editar quarteirão existente
        await quarteiraoService.update(parseInt(quarteiraoEditando.id), {
          nome: formData.nome,
          numero: parseInt(formData.numero),
          id_localidade: localidadeSelecionada?.id_localidade,
          id_zona: zonaSelecionada?.id_zona,
          status: formData.status,
          ...geoPayload,
        });
        Alert.alert('✅ Sucesso', 'Quarteirão atualizado com sucesso!');
      } else {
        // Adicionar novo quarteirão
        await quarteiraoService.create({
          nome: formData.nome,
          numero: parseInt(formData.numero),
          localidade_nome: formData.localidade,
          zona_nome: formData.zona,
          status: formData.status,
          ...geoPayload,
        });
        Alert.alert('✅ Sucesso', 'Quarteirão cadastrado com sucesso!');
      }
      
      // Recarregar lista
      await carregarQuarteiroes();
      setModalVisible(false);
    } catch (error: any) {
      if (!error?.response) {
        try {
          await openDatabase();
          const localPayload = {
            nome: formData.nome,
            numero: parseInt(formData.numero),
            localidade_nome: formData.localidade,
            zona_nome: formData.zona,
            status: formData.status,
            area_m2: mapData.area_m2,
            ...geoPayload,
          };
          if (editando && quarteiraoEditando && !Number.isNaN(Number(quarteiraoEditando.id))) {
            throw error;
          }
          if (editando && quarteiraoEditando) {
            await quarteiraoLocalRepo.updateLocal(quarteiraoEditando.id, localPayload);
          } else {
            await quarteiraoLocalRepo.createLocal(localPayload);
          }
          Alert.alert('Salvo offline', 'Quarteirão gravado localmente e marcado para sincronização.');
          await carregarQuarteiroes();
          setModalVisible(false);
          return;
        } catch (offlineError: any) {
          if (offlineError !== error) {
            Alert.alert('Erro', 'Não foi possível salvar o quarteirão localmente.');
            return;
          }
        }
      }
      const mensagem = error.response?.data?.error || 'Não foi possível salvar o quarteirão. Verifique se a localidade e zona existem.';
      Alert.alert('Erro', mensagem);
    }
  };

  // Função para excluir quarteirão
  const excluirQuarteirao = async (id: string) => {
    Alert.alert(
      '⚠️ Confirmar exclusão',
      'Tem certeza que deseja excluir este quarteirão?',
      [
        { text: '❌ Cancelar', style: 'cancel' },
        {
          text: '🗑️ Excluir',
          style: 'destructive',
          onPress: async () => {
            try {
              await quarteiraoService.delete(parseInt(id));
              const novosQuarteiroes = quarteiroes.filter(q => q.id !== id);
              setQuarteiroes(novosQuarteiroes);
              Alert.alert('✅ Sucesso', 'Quarteirão excluído com sucesso!');
            } catch (error) {
              Alert.alert('Erro', 'Não foi possível excluir o quarteirão');
            }
          },
        },
      ]
    );
  };

  // Renderizar cada quarteirão
  const renderQuarteiraoItem = (quarteirao: Quarteirao) => {
    const expanded = !!expandedQuarteiroes[quarteirao.id];
    const toggleExpanded = () => setExpandedQuarteiroes((current) => ({
      ...current,
      [quarteirao.id]: !current[quarteirao.id],
    }));

    return (
      <View style={[styles.quarteiraoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {/* Cabeçalho do card */}
        <TouchableOpacity style={[styles.cardHeader, { backgroundColor: colors.card }]} onPress={toggleExpanded} activeOpacity={0.75}>
          <View style={styles.cardHeaderLeft}>
            <View style={styles.numeroContainer}>
              <Ionicons name="map-outline" size={20} color="#FFFFFF" />
            </View>
            <View style={styles.nomeContainer}>
              <Text style={[styles.nomeText, { color: colors.text }]}>{quarteirao.nome}</Text>
              <Text style={[styles.cardSubtitle, { color: colors.textSecondary }]}>QUARTEIRÃO {quarteirao.numero}</Text>
            </View>
          </View>
          
          <View style={[
            styles.statusContainer,
            { backgroundColor: quarteirao.status === 'Ativo' ? '#4CAF50' : '#FF9800' }
          ]}>
            <Text style={styles.statusText}>
              {quarteirao.status === 'Ativo' ? 'Ativo' : 'Inativo'}
            </Text>
          </View>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={colors.textSecondary}
            style={styles.expandIcon}
          />
        </TouchableOpacity>

        {expanded && quarteirao.geojson && (
          <View style={styles.cardMap}>
            <QuarteiraoMapWebView
              initialPolygon={quarteirao.geojson}
              initialCenter={
                quarteirao.latitude !== undefined && quarteirao.longitude !== undefined
                  ? { lat: quarteirao.latitude, lng: quarteirao.longitude }
                  : undefined
              }
              interactive={false}
              height={150}
            />
          </View>
        )}

        {expanded && <View style={[styles.cardDetails, { backgroundColor: colors.card }]}>
          <View style={styles.detailRow}>
            <View style={styles.detailItem}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Localidade:</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>{quarteirao.localidade}</Text>
            </View>
            
            <View style={styles.detailItem}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Zona:</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>{quarteirao.zona}</Text>
            </View>
          </View>
          <View style={styles.detailRow}>
            <View style={styles.detailItem}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Latitude:</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>
                {quarteirao.latitude !== undefined ? quarteirao.latitude.toFixed(6) : 'N/A'}
              </Text>
            </View>
            <View style={styles.detailItem}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Longitude:</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>
                {quarteirao.longitude !== undefined ? quarteirao.longitude.toFixed(6) : 'N/A'}
              </Text>
            </View>
          </View>
        </View>}

        {expanded && <View style={styles.cardActions}>
          <TouchableOpacity 
            style={[styles.actionButton, styles.editButton]}
            onPress={() => abrirModalEdicao(quarteirao)}
          >
            <Ionicons name="create-outline" size={16} color="#2196F3" />
            <Text style={[styles.actionButtonText, {color: '#2196F3', marginLeft: 4}]}>Editar</Text>
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={[styles.actionButton, styles.deleteButton]}
            onPress={() => excluirQuarteirao(quarteirao.id)}
          >
            <Ionicons name="trash-outline" size={16} color="#FF5252" />
            <Text style={[styles.actionButtonText, {color: '#FF5252', marginLeft: 4}]}>Excluir</Text>
          </TouchableOpacity>
        </View>}
      </View>
    );
  };

  // Conteúdo principal
  const renderContent = () => {
    if (loading && quarteiroes.length === 0) {
      return (
        <View style={styles.loadingContainer}>
          <Ionicons name="hourglass-outline" size={48} color={colors.textSecondary} />
          <Text style={styles.loadingText}>Carregando quarteirões...</Text>
        </View>
      );
    }

    if (quarteiroesFiltrados.length === 0) {
      return (
        <View style={styles.emptyContainer}>
          <Ionicons name="search" size={64} color="#ccc" />
          <Text style={styles.emptyText}>
            {busca ? 'Nenhum quarteirão encontrado' : 'Nenhum quarteirão cadastrado'}
          </Text>
          {busca ? (
            <Text style={styles.emptySubtext}>
              Não encontramos quarteirões com "{busca}"
            </Text>
          ) : (
            <Text style={styles.emptySubtext}>
              Clique em "Novo Quarteirão" para adicionar o primeiro
            </Text>
          )}
        </View>
      );
    }

    return (
      <View style={{ flex: 1 }}>
        <ScrollView 
          style={styles.scrollContainer}
          onScroll={({ nativeEvent }) => {
            const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
            if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 160) {
              setVisibleCount((current) => Math.min(current + PAGE_SIZE, quarteiroesFiltrados.length));
            }
          }}
          scrollEventThrottle={200}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        >
          {/* Lista de quarteirões */}
          <View style={styles.quarteiroesList}>
            {quarteiroesVisiveis.map((q) => (
              <View key={`quarteirao-${q.id}`}>
                {renderQuarteiraoItem(q)}
              </View>
            ))}
          </View>
        </ScrollView>

      </View>
    );
  };

  return (
    <View style={[styles.container, {
      paddingTop: Math.max(insets.top, StatusBar.currentHeight ?? 0) + 8,
      paddingLeft: insets.left,
      paddingRight: insets.right,
      backgroundColor: colors.background,
    }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.card} />
      
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity 
          style={styles.backButton}
          hitSlop={8}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Quarteirões Cadastrados</Text>
        <View style={styles.headerRight} />
      </View>

      {/* Barra de busca */}
      <View style={[styles.searchContainer, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={[styles.searchInputContainer, { backgroundColor: colors.input, borderColor: colors.border }]}>
          <Ionicons name="search" size={18} color={colors.textSecondary} style={styles.searchIcon} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholderTextColor={colors.placeholder}
            placeholder="Buscar quarteirão, localidade ou zona..."
            value={busca}
            onChangeText={setBusca}
            clearButtonMode="while-editing"
          />
          {busca.length > 0 && (
            <TouchableOpacity onPress={() => setBusca('')} style={styles.clearButton}>
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
        <Text style={[styles.resultadosText, { color: colors.textSecondary }]}>
          {busca ? `🔍 ${quarteiroesFiltrados.length} resultado(s) encontrado(s)` : ''}
        </Text>
      </View>

      {/* Controles superiores */}
      <View style={[styles.controls, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.controlsLeft}>
          <TouchableOpacity 
            style={[styles.newButton, { backgroundColor: colors.primary }]}
            onPress={abrirModalCadastro}
          >
            <Ionicons name="add" size={20} color="#FFFFFF" style={styles.plusIcon} />
            <Text style={styles.newButtonText}>Novo Quarteirão</Text>
          </TouchableOpacity>
        </View>

      </View>

      {/* Conteúdo */}
      {renderContent()}

      {/* Resumo */}
      {quarteiroesFiltrados.length > 0 && (
        <View style={[styles.summary, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <View style={styles.summaryItem}>
            <Ionicons name="stats-chart" size={16} color={colors.textSecondary} style={styles.summaryIcon} />
            <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Total:</Text>
            <Text style={[styles.summaryValue, { color: colors.text }]}>{totalItens}</Text>
          </View>
          <View style={styles.summaryItem}>
            <Ionicons name="resize" size={16} color={colors.textSecondary} style={styles.summaryIcon} />
            <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Área Total:</Text>
            <Text style={[styles.summaryValue, { color: colors.text }]}>
              {quarteiroesFiltrados.reduce((sum, q) => sum + q.area, 0).toFixed(1)} ha
            </Text>
          </View>
          <View style={styles.summaryItem}>
            <Ionicons name="checkmark-circle" size={16} color="#4CAF50" style={styles.summaryIcon} />
            <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Ativos:</Text>
            <Text style={[styles.summaryValue, { color: colors.text }]}>
              {quarteiroesFiltrados.filter(q => q.status === 'Ativo').length}
            </Text>
          </View>
        </View>
      )}

      {/* Modal de Cadastro/Edição */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => { if (autoSaveStatus !== 'saving') setModalVisible(false); }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {editando ? 'Editar Quarteirão' : 'Novo Quarteirão'}
              </Text>
              <TouchableOpacity 
                onPress={() => { if (autoSaveStatus !== 'saving') setModalVisible(false); }}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={modalScrollRef}
              style={styles.modalForm}
              keyboardShouldPersistTaps="handled"
            >
              {/* Mapa */}
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.text }]}>Polígono no Mapa *</Text>
                <QuarteiraoMapWebView
                  ref={mapRef}
                  initialPolygon={mapData?.geojson ?? null}
                  allowCreate={!editando}
                  onReady={() => setMapReady(true)}
                  onPolygonChanged={(data) => setMapData(data)}
                  parentScrollRef={modalScrollRef}
                  height={300}
                />
                {/* Preview dos dados capturados */}
                <View style={styles.mapPreview}>
                  <Text style={[styles.mapPreviewText, { color: colors.textSecondary }]}>
                    {mapData
                      ? `✅ Polígono capturado  |  Centro: ${mapData.centroid.lat.toFixed(5)}, ${mapData.centroid.lng.toFixed(5)}  |  Área: ${(mapData.area_m2 / 10000).toFixed(2)} ha`
                      : '⚠️ Nenhum polígono desenhado'}
                  </Text>
                </View>
                <TouchableOpacity style={styles.locationButton} onPress={detectarLocalizacao}>
                  <Ionicons name="locate" size={16} color="#fff" />
                  <Text style={styles.locationButtonText}>Detectar localização atual</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.text }]}>Número do Quarteirão *</Text>
                <TextInput
                  style={[styles.input, { color: colors.text, backgroundColor: colors.input, borderColor: colors.border }]}
                  placeholderTextColor={colors.placeholder}
                  placeholder="Ex: 1"
                  value={formData.numero}
                  onChangeText={(text) => setFormData({ ...formData, numero: text })}
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.text }]}>Nome do Quarteirão *</Text>
                <TextInput
                  style={[styles.input, { color: colors.text, backgroundColor: colors.input, borderColor: colors.border }]}
                  placeholderTextColor={colors.placeholder}
                  placeholder="Ex: Quarteirão Norte"
                  value={formData.nome}
                  onChangeText={(text) => setFormData({ ...formData, nome: text.toUpperCase() })}
                  autoCapitalize="characters"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.text }]}>Localidade *</Text>
                <TouchableOpacity
                  style={[styles.selectField, { backgroundColor: colors.input, borderColor: colors.border }]}
                  onPress={() => setSeletorAberto('localidade')}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.selectFieldText, { color: formData.localidade ? colors.text : colors.placeholder }]}>
                    {formData.localidade || 'Selecione uma localidade'}
                  </Text>
                  <Ionicons name="chevron-down" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.text }]}>Zona *</Text>
                <TouchableOpacity
                  style={[styles.selectField, { backgroundColor: colors.input, borderColor: colors.border }]}
                  onPress={() => setSeletorAberto('zona')}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.selectFieldText, { color: formData.zona ? colors.text : colors.placeholder }]}>
                    {formData.zona || 'Selecione uma zona'}
                  </Text>
                  <Ionicons name="chevron-down" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.text }]}>Área (hectares) (opcional)</Text>
                <TextInput
                  style={[styles.input, { color: colors.text, backgroundColor: colors.input, borderColor: colors.border }]}
                  placeholderTextColor={colors.placeholder}
                  placeholder="Ex: 5.2"
                  value={formData.area}
                  onChangeText={(text) => setFormData({ ...formData, area: text })}
                  keyboardType="decimal-pad"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.text }]}>Descrição (opcional)</Text>
                <TextInput
                  style={[styles.input, styles.textArea, { color: colors.text, backgroundColor: colors.input, borderColor: colors.border }]}
                  placeholderTextColor={colors.placeholder}
                  placeholder="Descreva este quarteirão..."
                  value={formData.descricao}
                  onChangeText={(text) => setFormData({ ...formData, descricao: text })}
                  multiline
                  numberOfLines={3}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.text }]}>Status</Text>
                <View style={styles.radioGroup}>
                  <TouchableOpacity
                    key="ativo"
                    style={styles.radioButton}
                    onPress={() => setFormData({ ...formData, status: 'Ativo' })}
                  >
                    <Ionicons 
                      name={formData.status === 'Ativo' ? 'radio-button-on' : 'radio-button-off'} 
                      size={24} 
                      color={formData.status === 'Ativo' ? '#4CAF50' : '#999'} 
                    />
                    <Text style={[styles.radioLabel, { color: colors.text }]}>Ativo</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity
                    key="inativo"
                    style={styles.radioButton}
                    onPress={() => setFormData({ ...formData, status: 'Inativo' })}
                  >
                    <Ionicons 
                      name={formData.status === 'Inativo' ? 'radio-button-on' : 'radio-button-off'} 
                      size={24} 
                      color={formData.status === 'Inativo' ? '#FF9800' : '#999'} 
                    />
                    <Text style={[styles.radioLabel, { color: colors.text }]}>Inativo</Text>
                  </TouchableOpacity>
                </View>
              </View>
              
              {/* Aviso sobre onde os dados estão sendo salvos */}
              {!tabelaExiste && (
                <View style={styles.dataWarning}>
                  <Ionicons name="save-outline" size={22} color="#F57C00" style={styles.warningIcon} />
                  <Text style={[styles.warningText, { color: colors.warning }]}>
                    Dados sendo salvos localmente
                  </Text>
                </View>
              )}
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => autoSaveStatus !== 'saving' && setModalVisible(false)}
                disabled={autoSaveStatus === 'saving'}
              >
                <Text style={styles.cancelButtonText}>{editando ? 'Fechar' : 'Cancelar'}</Text>
              </TouchableOpacity>
              
              {editando && <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={cancelarAtualizacao}
                disabled={autoSaveStatus === 'saving'}
              >
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </TouchableOpacity>}

              {editando ? (
                <Text numberOfLines={2} style={{ color: autoSaveStatus === 'error' ? colors.danger : colors.textSecondary, alignSelf: 'center', flexShrink: 1, fontSize: 12, marginHorizontal: 4 }}>
                  {autoSaveStatus === 'saving' ? 'Salvando alterações…' : autoSaveStatus === 'error' ? 'Falha ao salvar. Tente novamente.' : 'Alterações salvas automaticamente'}
                </Text>
              ) : <TouchableOpacity
                style={[styles.modalButton, styles.saveButton]}
                onPress={salvarQuarteirao}
              >
                <Text style={styles.saveButtonText}>Cadastrar</Text>
              </TouchableOpacity>}
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={seletorAberto !== null}
        onRequestClose={() => setSeletorAberto(null)}
      >
        <View style={styles.selectorOverlay}>
          <View style={[styles.selectorContent, { backgroundColor: colors.card }]}>
            <View style={styles.selectorHeader}>
              <Text style={[styles.selectorTitle, { color: colors.text }]}>
                {seletorAberto === 'localidade' ? 'Selecionar localidade' : 'Selecionar zona'}
              </Text>
              <TouchableOpacity onPress={() => setSeletorAberto(null)} style={styles.closeButton}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={styles.selectorList}
              contentContainerStyle={styles.selectorListContent}
              showsVerticalScrollIndicator
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              {(seletorAberto === 'localidade' ? localidades : zonas).map((item) => {
                const nome = seletorAberto === 'localidade' ? item.nome_localidade : item.nome_zona;
                const codigo = seletorAberto === 'localidade' ? item.co_localidade : item.co_zona;
                const selecionado = seletorAberto === 'localidade'
                  ? formData.localidade === nome
                  : formData.zona === nome;
                return (
                  <TouchableOpacity
                    key={seletorAberto === 'localidade' ? item.id_localidade : item.id_zona}
                    style={[styles.pickerOption, selecionado && styles.pickerOptionSelected]}
                    onPress={() => {
                      setFormData((atual) => seletorAberto === 'localidade'
                        ? { ...atual, localidade: nome }
                        : { ...atual, zona: nome });
                      setSeletorAberto(null);
                    }}
                  >
                    <Text style={[styles.pickerOptionText, { color: colors.text }, selecionado && { color: colors.primary }]}>
                      {selecionado ? '✓ ' : ''}{nome}{codigo ? ` - ${codigo}` : ''}
                    </Text>
                    {selecionado && <Ionicons name="checkmark" size={20} color={colors.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F4F7FB',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#16324F',
    flex: 1,
    textAlign: 'center',
  },
  headerRight: {
    width: 40,
  },
  // Busca
  searchContainer: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
  },
  searchInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F9FC',
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E1E8F0',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 10,
    color: '#333',
  },

  resultadosText: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
  },
  // Controles
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E3EAF3',
  },
  controlsLeft: {
    flex: 1,
  },
  controlsRight: {
    alignItems: 'flex-end',
  },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2F80ED',
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 9,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  plusIcon: {
    marginRight: 8,
  },
  newButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  // Itens por página
  itemsPerPageContainer: {
    alignItems: 'center',
  },
  itemsPerPageLabel: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  itemsPerPageButtons: {
    flexDirection: 'row',
    backgroundColor: '#EEF3F8',
    borderRadius: 6,
    padding: 2,
  },
  itemsPerPageButton: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    marginHorizontal: 2,
  },
  itemsPerPageButtonActive: {
    backgroundColor: '#FFFFFF',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 1,
  },
  itemsPerPageButtonText: {
    fontSize: 12,
    color: '#666',
    fontWeight: '600',
  },
  itemsPerPageButtonTextActive: {
    color: '#2F80ED',
  },
  // Loading
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },

  loadingText: {
    fontSize: 16,
    color: '#666',
  },
  // Scroll e conteúdo
  scrollContainer: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  localDataWarning: {
    backgroundColor: '#FFF3CD',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FFEAA7',
    alignItems: 'center',
    marginBottom: 16,
  },
  warningIcon: {
    fontSize: 20,
    marginBottom: 8,
  },
  warningText: {
    fontSize: 14,
    color: '#856404',
    textAlign: 'center',
    fontWeight: '600',
  },
  // Cards de quarteirão
  quarteiroesList: {
    paddingBottom: 16,
  },
  quarteiraoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.07,
    shadowRadius: 5,
    borderWidth: 1,
    borderColor: '#E4EBF3',
  },
  cardMap: {
    height: 150,
    marginBottom: 12,
    borderRadius: 8,
    overflow: 'hidden',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  expandIcon: {
    marginLeft: 8,
    marginTop: 8,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 12,
  },
  numeroContainer: {
    backgroundColor: '#2F80ED',
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  numeroText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  nomeContainer: {
    flex: 1,
  },
  nomeText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#17324D',
    marginBottom: 2,
  },
  cardSubtitle: {
    fontSize: 11,
    letterSpacing: 0.4,
    color: '#6B86A3',
    fontWeight: '600',
  },
  descricaoText: {
    fontSize: 13,
    color: '#666',
    lineHeight: 18,
  },
  statusContainer: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    minWidth: 64,
  },
  statusText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  // Detalhes do card
  cardDetails: {
    marginBottom: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  detailItem: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 13,
    color: '#6B86A3',
    marginBottom: 2,
    fontWeight: '600',
  },
  detailValue: {
    fontSize: 14,
    color: '#17324D',
  },
  // Ações do card
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
    borderWidth: 1,
  },
  editButton: {
    borderColor: '#B8D5F8',
    backgroundColor: '#F1F7FF',
  },
  deleteButton: {
    borderColor: '#FF5252',
    backgroundColor: '#FFF5F5',
  },
  actionButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  // Paginação
  paginacaoContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E5EA',
  },
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: '#F5F5F7',
  },
  navButtonDisabled: {
    backgroundColor: '#F0F0F0',
    opacity: 0.5,
  },
  navButtonText: {
    fontSize: 13,
    color: '#333',
    fontWeight: '600',
  },
  navButtonTextDisabled: {
    color: '#999',
  },
  paginasContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  paginaButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 2,
    backgroundColor: '#F5F5F7',
  },
  paginaButtonActive: {
    backgroundColor: '#2F80ED',
  },
  paginaButtonText: {
    fontSize: 14,
    color: '#333',
    fontWeight: '600',
  },
  paginaButtonTextActive: {
    color: '#FFFFFF',
  },
  // Informações de paginação
  paginationInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#F9F9F9',
    borderTopWidth: 1,
    borderTopColor: '#E5E5EA',
  },
  paginationText: {
    fontSize: 12,
    color: '#666',
  },
  // Empty state
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },

  emptyText: {
    fontSize: 18,
    color: '#666',
    marginTop: 8,
    fontWeight: '600',
  },
  emptySubtext: {
    fontSize: 14,
    color: '#999',
    marginTop: 8,
    textAlign: 'center',
    maxWidth: 300,
  },
  // Warning
  warningBox: {
    marginTop: 20,
    padding: 16,
    backgroundColor: '#FFF3CD',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FFEAA7',
    alignItems: 'center',
    maxWidth: 300,
  },
  dataWarning: {
    backgroundColor: '#D4EDDA',
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#C3E6CB',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
  },
  // Summary
  summary: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E5EA',
    backgroundColor: '#F9F9F9',
  },
  summaryItem: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  summaryIcon: {
    marginRight: 6,
  },
  summaryLabel: {
    fontSize: 11,
    color: '#666',
    marginRight: 4,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#17324D',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E3EAF3',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#17324D',
  },

  modalForm: {
    padding: 20,
  },
  inputGroup: {
    marginBottom: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  helperText: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
    fontStyle: 'italic',
  },
  input: {
    borderWidth: 1,
    borderColor: '#DCE6F0',
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#F8FAFD',
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  radioGroup: {
    flexDirection: 'row',
    gap: 20,
  },
  radioButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  radioLabel: {
    fontSize: 16,
    color: '#333',
  },
  modalFooter: {
    flexDirection: 'row',
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: '#E5E5EA',
  },
  modalButton: {
    flex: 1,
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: '#F5F5F7',
    marginRight: 8,
  },
  saveButton: {
    backgroundColor: '#2F80ED',
    marginLeft: 8,
  },
  cancelButtonText: {
    color: '#666',
    fontSize: 16,
    fontWeight: '600',
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  // Mapa
  mapPreview: {
    marginTop: 6,
    padding: 8,
    backgroundColor: '#F0F4F0',
    borderRadius: 6,
  },
  mapPreviewText: {
    fontSize: 12,
    color: '#444',
  },
  locationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    backgroundColor: '#2196F3',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 6,
    alignSelf: 'flex-start',
    gap: 6,
  },
  locationButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  clearButton: {
    padding: 4,
  },
  closeButton: {
    padding: 4,
  },
  // Seletores reutilizados para Localidade e Zona.
  selectField: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#DCE6F0',
    borderRadius: 10,
    backgroundColor: '#F8FAFD',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectFieldText: {
    flex: 1,
    fontSize: 16,
    color: '#17324D',
  },
  selectFieldPlaceholder: {
    color: '#7C8CA0',
  },
  selectorOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  selectorContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '70%',
  },
  selectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E3EAF3',
  },
  selectorTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#17324D',
  },
  selectorList: {
    flexGrow: 0,
  },
  selectorListContent: {
    paddingBottom: 24,
  },
  pickerOption: {
    padding: 12,
    minHeight: 52,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pickerOptionSelected: {
    backgroundColor: '#E8F5E9',
  },
  pickerOptionText: {
    fontSize: 16,
    color: '#333',
  },
  pickerOptionTextSelected: {
    color: '#4CAF50',
    fontWeight: '600',
  },
});

export default CadastroQuarteirao;
