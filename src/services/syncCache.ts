import AsyncStorage from '@react-native-async-storage/async-storage';

export type ReferenceCacheKey =
  | 'zonas'
  | 'localidades'
  | 'quarteiroes'
  | 'faces'
  | 'imoveis'
  | 'producaoOpcoes';

const cacheKey = (name: ReferenceCacheKey, userId = 'default') => `@ecampo/sync-cache/${userId}/${name}`;

export async function saveReferenceCache(name: ReferenceCacheKey, value: unknown, userId = 'default') {
  await AsyncStorage.setItem(cacheKey(name, userId), JSON.stringify(value));
}

export async function readReferenceCache<T>(name: ReferenceCacheKey, userId = 'default'): Promise<T | null> {
  const value = await AsyncStorage.getItem(cacheKey(name, userId));
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export async function saveReferenceSnapshot(snapshot: Partial<Record<ReferenceCacheKey, unknown>>, userId = 'default') {
  const entries = Object.entries(snapshot) as [ReferenceCacheKey, unknown][];
  await AsyncStorage.multiSet(entries.map(([name, value]) => [cacheKey(name, userId), JSON.stringify(value)]));
}
