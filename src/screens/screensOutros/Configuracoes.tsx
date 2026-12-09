import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, View, Text, StyleSheet, StatusBar, ScrollView, Switch, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { getProfilePhotoStorageKey, saveProfilePhoto } from '../../services/profilePhoto';
import { useTheme } from '../../contexts/ThemeContext';

const getSupportedImageExtension = (asset: ImagePicker.ImagePickerAsset): 'jpg' | 'png' | null => {
  const mimeType = asset.mimeType?.toLowerCase();
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') return 'jpg';
  if (mimeType) return null;

  const fileExtension = (asset.fileName || asset.uri.split(/[?#]/)[0]).split('.').pop()?.toLowerCase();
  if (fileExtension === 'png') return 'png';
  if (fileExtension === 'jpg' || fileExtension === 'jpeg') return 'jpg';
  return null;
};

const Configuracoes: React.FC = () => {
  const { colors, isDark, toggleTheme } = useTheme();
  const [userId, setUserId] = useState<string | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoOperation, setPhotoOperation] = useState<'idle' | 'picking' | 'saving'>('idle');

  const saveSelectedPhoto = async (asset: ImagePicker.ImagePickerAsset | undefined, selectedUserId: string | null) => {
    if (!asset || asset.type === 'video') {
      Alert.alert('Formato inválido', 'Selecione uma imagem no formato PNG ou JPG.');
      return;
    }

    const extension = getSupportedImageExtension(asset);
    if (!extension) {
      Alert.alert('Formato inválido', 'A foto de perfil aceita apenas arquivos PNG ou JPG.');
      return;
    }
    if (!selectedUserId) {
      Alert.alert('Foto do perfil', 'Não foi possível identificar o usuário conectado. Entre novamente no aplicativo.');
      return;
    }

    setPhotoOperation('saving');
    try {
      const savedUri = await saveProfilePhoto(selectedUserId, asset.uri, extension);
      setPhotoUri(savedUri);
    } catch (error: any) {
      Alert.alert('Foto do perfil', error?.message || 'Não foi possível salvar a foto selecionada.');
    } finally {
      setPhotoOperation('idle');
    }
  };

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const storedUserId = await AsyncStorage.getItem('userId');
        if (!active) return;
        setUserId(storedUserId);
        if (storedUserId) setPhotoUri(await AsyncStorage.getItem(getProfilePhotoStorageKey(storedUserId)));

        const pendingResults = await ImagePicker.getPendingResultAsync();
        const pendingResult = Array.isArray(pendingResults) ? pendingResults[0] : pendingResults;
        if (!active || !pendingResult) return;
        if ('code' in pendingResult) {
          Alert.alert('Foto do perfil', pendingResult.message || 'Não foi possível recuperar a imagem selecionada.');
          return;
        }
        if (!pendingResult.canceled) {
          await saveSelectedPhoto(pendingResult.assets?.[0], storedUserId);
        }
      } catch (error: any) {
        Alert.alert('Foto do perfil', error?.message || 'Não foi possível carregar a foto do perfil.');
      }
    };
    void initialize();
    return () => { active = false; };
  }, []);

  const addProfilePhoto = async () => {
    if (photoOperation !== 'idle') return;
    setPhotoOperation('picking');
    try {
      if (Platform.OS === 'ios') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Foto do perfil', 'Permita o acesso às fotos para escolher uma imagem.');
          return;
        }
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.9,
      });
      if (result.canceled) return;
      await saveSelectedPhoto(result.assets?.[0], userId);
    } catch (error: any) {
      Alert.alert('Foto do perfil', error?.message || 'Não foi possível abrir ou salvar a imagem selecionada.');
    } finally {
      setPhotoOperation('idle');
    }
  };

  return (
    <>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.section}>
          <View style={styles.titleRow}>
            <Ionicons name="settings-outline" size={27} color={colors.primary} />
            <Text style={[styles.title, { color: colors.text }]}>Configurações</Text>
          </View>
        </View>

        <View style={[styles.card, styles.photoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.photoInfo}>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={styles.photoPreview} />
            ) : (
              <View style={[styles.photoPlaceholder, { backgroundColor: colors.background }]}>
                <Ionicons name="person-outline" size={30} color={colors.textSecondary} />
              </View>
            )}
            <View style={styles.photoText}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Foto do perfil</Text>
              <Text style={[styles.photoHint, { color: colors.textSecondary }]}>Somente arquivos PNG ou JPG.</Text>
            </View>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.photoButton, { backgroundColor: colors.primary }, photoOperation !== 'idle' && styles.disabledButton]}
            onPress={addProfilePhoto}
            disabled={photoOperation !== 'idle'}
          >
            {photoOperation === 'saving'
              ? <ActivityIndicator size="small" color={colors.onPrimary} />
              : <Ionicons name="image-outline" size={18} color={colors.onPrimary} />}
            <Text style={[styles.photoButtonText, { color: colors.onPrimary }]}>
              {photoOperation === 'picking' ? 'Abrindo fotos...' : photoOperation === 'saving' ? 'Salvando...' : photoUri ? 'Alterar foto' : 'Adicionar foto'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.themeRow}>
            <View style={styles.themeLabel}>
              <Ionicons name={isDark ? 'moon-outline' : 'sunny-outline'} size={22} color={colors.primary} />
              <Text style={[styles.cardTitle, { color: colors.text }]}>Tema {isDark ? 'escuro' : 'claro'}</Text>
            </View>
            <Switch
              value={isDark}
              onValueChange={toggleTheme}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.card}
              ios_backgroundColor={colors.border}
              accessibilityLabel="Alternar entre tema claro e escuro"
            />
          </View>
        </View>
      </ScrollView>
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
  },
  section: {
    marginBottom: 20,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
  },
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  themeLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '600',
  },
  photoCard: {
    marginBottom: 16,
  },
  photoInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  photoPreview: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  photoPlaceholder: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoText: {
    flex: 1,
    marginLeft: 14,
  },
  photoHint: {
    fontSize: 13,
    marginTop: 4,
  },
  photoButton: {
    minHeight: 44,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  photoButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.6,
  },
});

export default Configuracoes;
