import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';

const PROFILE_PHOTO_KEY_PREFIX = '@ecampo/profile-photo-';
const PROFILE_PHOTO_FILE_PREFIX = 'profile-photo-';

export const getProfilePhotoStorageKey = (userId: string) => `${PROFILE_PHOTO_KEY_PREFIX}${userId}`;

export async function saveProfilePhoto(userId: string, sourceUri: string, extension: 'jpg' | 'png') {
  const directory = FileSystem.documentDirectory;
  if (!directory) throw new Error('O armazenamento local de fotos não está disponível.');

  const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUserId) throw new Error('Não foi possível identificar o usuário para salvar a foto.');

  const storageKey = getProfilePhotoStorageKey(userId);
  const previousUri = await AsyncStorage.getItem(storageKey);
  const destinationUri = `${directory}${PROFILE_PHOTO_FILE_PREFIX}${safeUserId}-${Date.now()}-${Math.random().toString(16).slice(2)}.${extension}`;

  await FileSystem.copyAsync({ from: sourceUri, to: destinationUri });
  try {
    await AsyncStorage.setItem(storageKey, destinationUri);
  } catch (error) {
    await FileSystem.deleteAsync(destinationUri, { idempotent: true });
    throw error;
  }

  const previousFilePrefix = `${directory}${PROFILE_PHOTO_FILE_PREFIX}${safeUserId}-`;
  if (previousUri?.startsWith(previousFilePrefix)) {
    void FileSystem.deleteAsync(previousUri, { idempotent: true })
      .catch(error => console.warn('Não foi possível remover a foto de perfil anterior:', error));
  }

  return destinationUri;
}
