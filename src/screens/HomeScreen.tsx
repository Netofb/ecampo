import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Dimensions,
  StatusBar,
  Image
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authService, getApiUrlForDisplay } from '../services/api';
import { getProfilePhotoStorageKey } from '../services/profilePhoto';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navgation/AppNavigator';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { SyncService } from '../sync/SyncService';
import SyncResultModal from '../components/SyncResultModal';
import NetInfo from '@react-native-community/netinfo';


const { width } = Dimensions.get('window');

type HomeScreenNavigationProp = NativeStackNavigationProp<RootStackParamList, 'Home'>;



// Tipos para os dados
interface CardData {
  id: number;
  title: string;
  value: string;
  icon: string;
  color: string;
  description?: string;
}

interface DropdownItem {
  id: number;
  label: string;
  screen: string;
  icon?: string;
}

interface MenuItem {
  id: number;
  title: string;
  icon: string;
  hasDropdown: boolean;
  screen?: string;
  dropdownItems?: DropdownItem[];
}

interface DailyVisit {
  date: string;
  count: number;
}

interface ActivitySummary {
  activity: string;
  count: number;
}

function formatSyncDate(value: string | null) {
  if (!value) return 'Nunca sincronizado';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Data indisponível' : `Última sincronização: ${date.toLocaleString('pt-BR')}`;
}

const HomeScreen: React.FC = () => {
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userName, setUserName] = useState<string>('');
  const [userIbge, setUserIbge] = useState<string>('');
  const [userPhoto, setUserPhoto] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [activeDropdown, setActiveDropdown] = useState<number | null>(null);
  const [cards, setCards] = useState<CardData[]>([]);
  const [visitsByDay, setVisitsByDay] = useState<DailyVisit[]>([]);
  const [activitiesByType, setActivitiesByType] = useState<ActivitySummary[]>([]);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState('');
  const [syncStatus, setSyncStatus] = useState({ pending: 0, conflicts: 0, lastSync: null as string | null });
  const [syncing, setSyncing] = useState(false);
  const [syncModalVisible, setSyncModalVisible] = useState(false);
  const [syncModalData, setSyncModalData] = useState({ pushedSuccess: 0, pulled: 0, pushedConflicts: 0, pushedErrors: 0 });
  const autoSyncInProgress = useRef(false);
  const manualSyncInProgress = useRef(false);
  const statsRequestInProgress = useRef(false);
  const previousNetworkState = useRef<boolean | null>(null);
  const hasSeenNetworkState = useRef(false);
  const profilePhotoUri = /^(https?:\/\/|data:image\/|file:\/\/)/i.test(userPhoto) ? userPhoto : '';
  const maxVisits = Math.max(0, ...visitsByDay.map(day => day.count));
  const chartScaleMax = Math.max(4, Math.ceil(maxVisits / 4) * 4);
  const chartScale = [4, 3, 2, 1, 0].map(step => Math.round(chartScaleMax * step / 4));
  const maxActivityCount = Math.max(0, ...activitiesByType.map(activity => activity.count));


    // Itens do menu lateral com navegação
  const menuItems: MenuItem[] = [
    { 
      id: 0, 
      title: 'Sincronizar', 
      icon: 'sync-outline', 
      hasDropdown: false,
      screen: 'sync'
    },
    { 
      id: 1, 
      title: 'Cadastros', 
      icon: 'create-outline', 
      hasDropdown: true,
      dropdownItems: [
        { id: 11, label: 'Cadastrar Quarteirão', screen: 'CadastroQuarteirao', icon: 'location-outline' },
        { id: 12, label: 'Cadastrar Face', screen: 'CadastroFace', icon: 'home-outline' },
        { id: 13, label: 'Cadastrar Imóvel', screen: 'CadastroImovel', icon: 'business-outline' },
       
      ]
    },
    { 
      id: 2, 
      title: 'Produção', 
      icon: 'clipboard-outline', 
      hasDropdown: true,
      dropdownItems: [
        { id: 21, label: 'Registrar atividade', screen: 'ProducaoInicio', icon: 'add-circle-outline' },
      ]
    },
    { 
      id: 3, 
      title: 'Relatórios', 
      icon: 'stats-chart-outline', 
      hasDropdown: true,
      dropdownItems: [
        { id: 31, label: 'Relatório de Atividades', screen: 'RelatorioGeral', icon: 'document-text-outline' },
      ]
    },
    { 
      id: 4, 
      title: 'Mapas', 
      icon: 'map-outline', 
      hasDropdown: true,
      dropdownItems: [
        { id: 41, label: 'Meu mapa de campo', screen: 'MapaQuarteiroes', icon: 'map-outline' },
      ]
    },
    // Itens SEM dropdown (vão direto para uma tela)
    { 
      id: 5, 
      title: 'Configurações', 
      icon: 'settings-outline', 
      hasDropdown: false,
      screen: 'Configuracoes'
    },
    { 
      id: 6, 
      title: 'Ajuda', 
      icon: 'help-circle-outline', 
      hasDropdown: false,
      screen: 'Ajuda'
    },
  ];

  // Mapeamento para navegação dos cards
  const cardNavigation: Record<number, string> = {
    1: 'CadastroQuarteirao',
    2: 'CadastroFace',
    3: 'CadastroImovel',
    4: 'Localidades',
  };

  const refreshProfilePhoto = async () => {
    try {
      const [userId, serverPhoto] = await Promise.all([
        AsyncStorage.getItem('userId'),
        AsyncStorage.getItem('userPhoto'),
      ]);
      const localPhoto = userId ? await AsyncStorage.getItem(getProfilePhotoStorageKey(userId)) : null;
      setUserPhoto(localPhoto || serverPhoto || '');
    } catch (error) {
      console.error('Erro ao carregar foto do perfil:', error);
    }
  };

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      void refreshProfilePhoto();
      void loadStats();
    });
    return unsubscribe;
  }, [navigation]);

  useEffect(() => {
    loadUserData();
    loadSyncStatus();
    void loadStats();
  }, []);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(async (state) => {
      const connected = state.isConnected === true && state.isInternetReachable !== false;
      if (!hasSeenNetworkState.current) {
        hasSeenNetworkState.current = true;
        previousNetworkState.current = connected;
        return;
      }
      const reconnected = previousNetworkState.current === false && connected;
      previousNetworkState.current = connected;
      if (!reconnected || autoSyncInProgress.current || manualSyncInProgress.current) return;
      autoSyncInProgress.current = true;
      try {
        await SyncService.downloadReferenceData();
        await loadSyncStatus();
      } catch {
        // A conexão recém-restaurada pode ainda não estar pronta; a próxima tentativa manual continua disponível.
      } finally {
        autoSyncInProgress.current = false;
      }
    });
    return unsubscribe;
  }, []);

  const loadSyncStatus = async () => {
    try {
      const status = await SyncService.getSyncStatus();
      setSyncStatus(status);
    } catch (error) {
      console.error('Erro ao carregar status de sync:', error);
    }
  };
// Função para lidar com a sincronização e mostrar o modal de resultados 
  const handleSync = async () => {
    if (manualSyncInProgress.current || autoSyncInProgress.current) return;
    manualSyncInProgress.current = true;
    setSyncing(true);
    try {
      const result = await SyncService.sync();

      setSyncModalData({
        pushedSuccess: result.pushed.success,
        pulled: result.pulled,
        pushedConflicts: result.pushed.conflicts,
        pushedErrors: result.pushed.errors,
      });
      setSyncModalVisible(true);

      await loadSyncStatus();
      await loadStats();
    } catch (error: any) {
      Alert.alert('Erro', error?.message ?? 'Falha na sincronização');
    } finally {
      manualSyncInProgress.current = false;
      setSyncing(false);
    }
  };

  const loadUserData = async () => {
    try {
      const name = await AsyncStorage.getItem('userName');
      const ibge = await AsyncStorage.getItem('userIbge');
      
      if (name) setUserName(name);
      if (ibge) setUserIbge(ibge);
      await refreshProfilePhoto();
      
      // Define cards vazios imediatamente
      setCards([
        { id: 1, title: 'Quarteirões Cadastrados', value: '', icon: 'location', color: '#4CAF50' },
        { id: 2, title: 'Faces cadastradas', value: '', icon: 'home', color: '#2196F3' },
        { id: 3, title: 'Imóveis Cadastrados', value: '', icon: 'business', color: '#FF9800' },
        { id: 4, title: 'Localidades Cadastradas', value: '', icon: 'map', color: colors.location },
      ]);
      setLoading(false);
    } catch (error) {
      console.error('Erro ao carregar dados do usuário:', error);
      setLoading(false);
    }
  };

  const loadStats = async () => {
    if (statsRequestInProgress.current) return;
    statsRequestInProgress.current = true;
    setStatsLoading(true);
    setStatsError('');
    try {
      const apiUrl = getApiUrlForDisplay();
      const response = await fetch(`${apiUrl}/stats`, {
        headers: authService.getAuthHeaders(),
      });
      
      if (!response.ok) throw new Error('Erro ao carregar estatísticas');
      
      const data = await response.json();
      setCards([
        {
          id: 1,
          title: 'Quarteirões Cadastrados',
          value: String(data.quarteiroes || 0),
          icon: 'location',
          color: '#4CAF50',
        },
        {
          id: 2,
          title: 'Faces cadastradas',
          value: String(data.faces || 0),
          icon: 'home',
          color: '#2196F3',
        },
        {
          id: 3,
          title: 'Imóveis Cadastrados',
          value: String(data.imoveis || 0),
          icon: 'business',
          color: '#FF9800',
        },
        {
          id: 4,
          title: 'Localidades Cadastradas',
          value: String(data.localidades || 0),
          icon: 'map',
          color: colors.location,
        },
      ]);

      if (!Array.isArray(data.visitasPorDia) || !Array.isArray(data.atividadesPorTipo)) {
        setStatsError('O backend precisa ser atualizado para fornecer os dados reais dos gráficos.');
        return;
      }

      setVisitsByDay(data.visitasPorDia);
      setActivitiesByType(data.atividadesPorTipo);
    } catch (error) {
      console.error('Erro ao carregar estatísticas da página inicial:', error);
      setStatsError(error instanceof Error ? error.message : 'Não foi possível carregar os gráficos.');
    } finally {
      statsRequestInProgress.current = false;
      setStatsLoading(false);
    }
  };

  const handleLogout = async () => {
    Alert.alert(
      'Sair',
      'Deseja realmente sair da sua conta?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sair',
          style: 'destructive',
          onPress: async () => {
            await logout();
          },
        },
      ]
    );
  };

  const toggleDropdown = (id: number) => {
    setActiveDropdown(activeDropdown === id ? null : id);
  };

  const handleNavigation = (screenName: string) => {
    // Fecha o menu e dropdown
    setMenuOpen(false);
    setActiveDropdown(null);
    
    // Navega para a tela
    navigation.navigate(screenName as never);
  };

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Carregando...</Text>
      </View>
    );
  }

  return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.card} />
        
        {/* Header */}
        <View style={[styles.header, {
          marginTop: insets.top > 0 ? -50 : 0,
          backgroundColor: colors.card,
          borderBottomColor: colors.border,
        }]}>
          <View style={styles.headerLeft}>
            <TouchableOpacity
              style={styles.menuButton}
              onPress={() => setMenuOpen(!menuOpen)}
            >
              <Ionicons name={menuOpen ? 'close' : 'menu'} size={24} color={colors.text} />
            </TouchableOpacity>
            <Image
              source={require('../../assets/logos_prefeituras/APICUM.png')}
              style={styles.prefeituraLogo}
              resizeMode="contain"
              accessibilityLabel="Prefeitura de Apicum-Açu"
            />
          </View>

          {/* Logo (Centro) */}
          <View style={styles.logoContainer}>
            <Image 
              source={require('../../assets/eCampo_sem_fundo.png')}
              style={styles.LogoEcampo}
            /> 
          </View>

          {/* Perfil (Direita) */}
          <View style={styles.profileButton}>
            {profilePhotoUri ? (
              <Image
                source={{ uri: profilePhotoUri }}
                style={styles.profileImage}
                onError={() => setUserPhoto('')}
              />
            ) : (
              <View style={styles.profileImagePlaceholder}>
                <Text style={styles.profileInitials}>
                  {userName ? userName.charAt(0) : 'U'}
                </Text>
              </View>
            )}
            <View style={styles.profileInfo}>
              <Text style={[styles.profileName, { color: colors.text }]}>
                {userName || 'Usuário'}
              </Text>
              <Text style={[styles.profileIbge, { color: colors.textSecondary }]}>
                {userIbge || 'N/A'}
              </Text>
            </View>
          </View>
        </View>

        {/* Conteúdo Principal */}
        <View style={styles.mainContainer}>
          {/* Menu Lateral (condicional) */}
          {menuOpen && (
            <View style={[styles.sideMenu, { backgroundColor: colors.card, borderRightColor: colors.border }]}>
              <View style={[styles.menuHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.menuTitle, { color: colors.text }]}>Menu</Text>
              </View>
              <ScrollView style={styles.menuItems}>
                {menuItems.map((item) => (
                  <View key={item.id}>
                    {/* Item principal do menu */}
                    <TouchableOpacity
                      style={[styles.menuItem, { borderBottomColor: colors.border }]}
                      onPress={() => {
                        if (item.id === 0) {
                          setMenuOpen(false);
                          handleSync();
                        } else if (item.hasDropdown) {
                          toggleDropdown(item.id);
                        } else if (item.screen) {
                          handleNavigation(item.screen);
                        }
                      }}
                    >
                      <View style={styles.menuItemLeft}>
                        <Ionicons name={item.icon as any} size={20} color={colors.text} style={styles.menuItemIcon} />
                        <View>
                          <Text style={[styles.menuItemText, { color: colors.text }]}>{item.title}</Text>
                          {item.id === 0 && (
                            <>
                              <Text style={[styles.syncSummary, { color: colors.textSecondary }]}>
                                {syncStatus.pending} pendente(s) · {syncStatus.conflicts} conflito(s)
                              </Text>
                              <Text style={[styles.syncSummary, { color: colors.textSecondary }]}>
                                {formatSyncDate(syncStatus.lastSync)}
                              </Text>
                            </>
                          )}
                        </View>
                        {item.id === 0 && syncStatus.pending > 0 && (
                          <View style={[styles.menuBadge, { backgroundColor: colors.danger }]}>
                            <Text style={styles.menuBadgeText}>{syncStatus.pending}</Text>
                          </View>
                        )}
                        {item.id === 0 && syncStatus.conflicts > 0 && (
                          <View style={[styles.menuBadge, { backgroundColor: '#B45309' }]}>
                            <Text style={styles.menuBadgeText}>{syncStatus.conflicts}</Text>
                          </View>
                        )}
                      </View>
                      {item.hasDropdown && (
                        <Ionicons name={activeDropdown === item.id ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
                      )}
                    </TouchableOpacity>
                    
                    {/* Dropdown com itens navegáveis */}
                    {activeDropdown === item.id && item.hasDropdown && item.dropdownItems && (
                      <View style={[styles.dropdownContent, { backgroundColor: isDark ? colors.background : '#F9F9F9' }]}>
                        {item.dropdownItems.map((dropdownItem) => (
                          <TouchableOpacity 
                            key={dropdownItem.id}
                            style={[styles.dropdownItem, { borderBottomColor: colors.border }]}
                            onPress={() => handleNavigation(dropdownItem.screen)}
                          >
                            {dropdownItem.icon && (
                              <Ionicons name={dropdownItem.icon as any} size={18} color={colors.textSecondary} style={styles.dropdownItemIcon} />
                            )}
                            <Text style={[styles.dropdownItemText, { color: colors.textSecondary }]}>{dropdownItem.label}</Text>
                            <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                ))}
              </ScrollView>
              
              {/* Footer do Menu */}
              <View style={[styles.menuFooter, { borderTopColor: colors.border }]}>
              
                
                <TouchableOpacity 
                  style={styles.logoutMenuButton} 
                  onPress={handleLogout}
                >
                  <Ionicons name="log-out-outline" size={20} color={colors.danger} style={styles.logoutIcon} />
                  <Text style={[styles.logoutMenuText, { color: colors.danger }]}>Sair</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Dashboard principal */}
          <ScrollView style={[styles.content, menuOpen && styles.contentWithMenu]} contentContainerStyle={styles.dashboardContent}>
            <View style={styles.dashboardCards}>
              {cards.map((card) => (
                <TouchableOpacity key={card.id} activeOpacity={0.85} onPress={() => { const screen = cardNavigation[card.id]; if (screen) navigation.navigate(screen as never); }} style={[styles.dashboardCard, { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.shadow }]}>
                  <View style={styles.dashboardCardText}><Text style={[styles.dashboardCardTitle, { color: colors.textSecondary }]}>{card.title}</Text><Text style={[styles.dashboardCardValue, { color: colors.text }]}>{card.value || '0'}</Text></View>
                  <View style={[styles.dashboardIcon, { backgroundColor: `${card.color}18` }]}><Ionicons name={card.icon as any} size={27} color={card.color} /></View>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.dashboardColumns}>
              <View style={[styles.chartPanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.chartTitle, { color: colors.text }]}>Visitas de imóveis - últimos 7 dias</Text>
                <View style={styles.chartLegend}><View style={[styles.legendBar, { backgroundColor: colors.primary }]} /><Text style={[styles.legendText, { color: colors.textSecondary }]}>Visitas registradas</Text></View>
                <View style={styles.chartArea}>
                  <View style={styles.chartYAxis}>{chartScale.map((value, index) => <Text key={index} style={[styles.axisText, { color: colors.textSecondary }]}>{value}</Text>)}</View>
                  <View style={styles.chartPlot}>
                    {[0, 1, 2, 3, 4].map(row => <View key={row} style={[styles.chartGridLine, { top: `${row * 25}%` }]} />)}
                    {statsLoading ? (
                      <View style={styles.chartMessage}><ActivityIndicator color={colors.primary} /></View>
                    ) : statsError ? (
                      <View style={styles.chartMessage}><Text style={[styles.emptyChartText, { color: colors.textSecondary }]}>{statsError}</Text></View>
                    ) : (
                      <View style={styles.chartBars}>
                        {visitsByDay.map(day => (
                          <View key={day.date} style={styles.chartBarColumn}>
                            <View style={styles.chartBarTrack}>
                              <View style={[styles.chartBar, { height: `${maxVisits ? (day.count / chartScaleMax) * 100 : 0}%`, backgroundColor: colors.primary }]} />
                            </View>
                            <Text style={[styles.chartDate, { color: colors.textSecondary }]}>{`${day.date.slice(8, 10)}/${day.date.slice(5, 7)}`}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                </View>
                <Text style={[styles.axisCaption, { color: colors.textSecondary }]}>Data</Text>
              </View>

              <View style={[styles.summaryPanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.chartTitle, { color: colors.text }]}>Atividades por tipo - últimos 7 dias</Text>
                {statsLoading ? (
                  <View style={styles.summaryMessage}><ActivityIndicator color={colors.primary} /></View>
                ) : statsError ? (
                  <View style={styles.summaryMessage}><Text style={[styles.emptyChartText, { color: colors.textSecondary }]}>{statsError}</Text></View>
                ) : activitiesByType.length === 0 ? (
                  <View style={styles.summaryMessage}><Text style={[styles.emptyChartText, { color: colors.textSecondary }]}>Nenhuma atividade registrada no período.</Text></View>
                ) : (
                  <View style={styles.activitySummary}>
                    {activitiesByType.map((activity, index) => (
                      <View key={activity.activity} style={styles.activitySummaryItem}>
                        <View style={styles.activitySummaryLabelRow}>
                          <Text numberOfLines={1} style={[styles.activitySummaryLabel, { color: colors.text }]}>{activity.activity}</Text>
                          <Text style={[styles.activitySummaryCount, { color: colors.textSecondary }]}>{activity.count}</Text>
                        </View>
                        <View style={[styles.activityBarTrack, { backgroundColor: colors.border }]}>
                          <View style={[styles.activityBar, { width: `${maxActivityCount ? (activity.count / maxActivityCount) * 100 : 0}%`, backgroundColor: ['#4BC1C2', '#6B9EE8', '#F3A64A', '#8FBD65', '#B17CC6'][index % 5] }]} />
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            </View>
            
            <View style={styles.spacer} />
          </ScrollView>
        </View>
        <SyncResultModal
          visible={syncModalVisible}
          onClose={() => setSyncModalVisible(false)}
          pushedSuccess={syncModalData.pushedSuccess}
          pulled={syncModalData.pulled}
          pushedConflicts={syncModalData.pushedConflicts}
          pushedErrors={syncModalData.pushedErrors}
        />
      </SafeAreaView>
    );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 2,
  },
  menuButton: {
    padding: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  prefeituraLogo: {
    width: 200,
    height: 40,
    marginLeft: 10,
  },
  menuIcon: {
    fontSize: 24,
  },
  logoContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  LogoEcampo: {
    height: 50,
    width: 50,
  },
  syncButton: {
    padding: 8,
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  profileButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
  },
  profileImage: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 8,
    backgroundColor: '#E5E5EA',
  },
  profileImagePlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#4CAF50',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  profileInitials: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  profileInfo: {
    justifyContent: 'center',
  },
  profileName: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  profileIbge: {
    fontSize: 12,
  },
  mainContainer: {
    flex: 1,
    flexDirection: 'row',
  },
  sideMenu: {
    width: 280,
    borderRightWidth: 1,
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 2, height: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  menuHeader: {
    padding: 20,
    borderBottomWidth: 1,
  },
  menuTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  menuItems: {
    flex: 1,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
  },
  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  menuItemIcon: {
    marginRight: 12,
  },
  menuItemText: {
    fontSize: 16,
  },
  syncSummary: {
    fontSize: 10,
    marginTop: 2,
  },
  menuBadge: {
    marginLeft: 8,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  menuBadgeText: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: 'bold',
  },

  dropdownContent: {
    paddingLeft: 52,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
  },
  dropdownItemIcon: {
    marginRight: 10,
  },
  dropdownItemText: {
    fontSize: 14,
    flex: 1,
  },

  menuFooter: {
    padding: 20,
    borderTopWidth: 1,
  },
  settingsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  settingsIcon: {
    fontSize: 18,
    marginRight: 12,
  },
  settingsText: {
    fontSize: 14,
    color: '#666',
  },
  helpButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  helpIcon: {
    fontSize: 18,
    marginRight: 12,
  },
  helpText: {
    fontSize: 14,
    color: '#666',
  },
  logoutMenuButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  logoutIcon: {
    marginRight: 12,
  },
  logoutMenuText: {
    fontSize: 14,
  },
  content: {
    flex: 1,
    padding: 16,
  },
  dashboardContent: {
    flexGrow: 1,
    paddingBottom: 28,
  },
  contentWithMenu: {
    // Estilo quando o menu está aberto
  },
  welcomeTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  welcomeSubtitle: {
    fontSize: 16,
    marginBottom: 24,
  },
  cardsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  card: {
    width: (width - 48) / 2,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },

  cardTitle: {
    fontSize: 14,
    flex: 1,
  },
  cardContent: {
    marginBottom: 12,
  },
  cardValue: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  cardDescription: {
    fontSize: 12,
    color: '#888',
  },
  cardButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  cardButtonText: {
    fontSize: 14,
    fontWeight: '600',
    marginRight: 4,
  },

  dashboardCards: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
    marginBottom: 18,
  },
  dashboardCard: {
    flex: 1,
    flexBasis: 210,
    minHeight: 136,
    borderLeftWidth: 5,
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 3,
  },
  dashboardCardText: { flex: 1, paddingRight: 8 },
  dashboardCardTitle: { fontSize: 10, fontWeight: '800', lineHeight: 15, textTransform: 'uppercase' },
  dashboardCardValue: { fontSize: 30, fontWeight: '800', marginTop: 3 },
  dashboardIcon: { width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center' },
  dashboardColumns: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, width: '100%' },
  chartPanel: { flexGrow: 1, flexShrink: 1, flexBasis: 480, minHeight: 420, borderWidth: 1, borderRadius: 7, padding: 22 },
  summaryPanel: { flexGrow: 1, flexShrink: 1, flexBasis: 260, minHeight: 420, borderWidth: 1, borderRadius: 7, padding: 22 },
  chartTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center', marginBottom: 18 },
  chartLegend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginBottom: 8 },
  legendBar: { width: 18, height: 13, borderRadius: 3 },
  legendText: { fontSize: 13 },
  chartArea: { flex: 1, flexDirection: 'row', minHeight: 270 },
  chartYAxis: { width: 24, justifyContent: 'space-between', paddingBottom: 25, alignItems: 'flex-end' },
  axisText: { color: '#68727D', fontSize: 11 },
  chartPlot: { flex: 1, marginLeft: 8, position: 'relative', borderLeftWidth: 1, borderBottomWidth: 1, borderColor: '#D7DCE1' },
  chartGridLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#E1E4E7' },
  chartBars: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' },
  chartBarColumn: { flex: 1, alignItems: 'center' },
  chartBarTrack: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  chartBar: { width: '52%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  chartDate: { fontSize: 10, height: 24, textAlign: 'center' },
  chartMessage: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: 12 },
  emptyChartText: { fontSize: 13, textAlign: 'center' },
  axisCaption: { textAlign: 'center', fontSize: 12, marginTop: 4 },
  summaryMessage: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12 },
  activitySummary: { flex: 1, justifyContent: 'center', gap: 18 },
  activitySummaryItem: { gap: 7 },
  activitySummaryLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  activitySummaryLabel: { flex: 1, fontSize: 13, fontWeight: '600' },
  activitySummaryCount: { fontSize: 13, fontWeight: '700' },
  activityBarTrack: { height: 10, borderRadius: 5, overflow: 'hidden' },
  activityBar: { height: '100%', borderRadius: 5 },

  spacer: {
    height: 100,
  },
});

export default HomeScreen;
