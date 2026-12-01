import AsyncStorage from '@react-native-async-storage/async-storage';
import { addAuditoriaLocal } from './auditoriaLocal';

const STORAGE_KEY = '@ecampo/producao-local';

export type ProducaoLocal = {
  id: string;
  quarteiraoId: number;
  quarteiraoNome: string;
  cultura: string;
  safra: string;
  areaPlantada: string;
  quantidade: string;
  valor: string;
  payload?: Record<string, any>;
  createdAt: string;
  syncStatus: 'pending' | 'synced' | 'error';
  syncError?: string;
  serverId?: number;
};

export async function listProducaoLocal(): Promise<ProducaoLocal[]> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (!value) return [];
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

export async function addProducaoLocal(entry: Omit<ProducaoLocal, 'id' | 'createdAt' | 'syncStatus'>) {
  const current = await listProducaoLocal();
  const record: ProducaoLocal = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    createdAt: new Date().toISOString(),
    syncStatus: 'pending',
  };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([record, ...current]));
  await addAuditoriaLocal({ entidade: 'producao', acao: 'create', referencia: record.id, resumo: `Produção de ${record.cultura} no ${record.quarteiraoNome}` });
  return record;
}

export async function updateProducaoLocal(id: string, changes: Pick<ProducaoLocal, 'quarteiraoId' | 'quarteiraoNome' | 'cultura' | 'safra' | 'payload'>) {
  const current = await listProducaoLocal();
  const existing = current.find(entry => entry.id === id);
  if (!existing) throw new Error('Visita não encontrada neste aparelho. Atualize a lista e tente novamente.');
  const updated: ProducaoLocal = {
    ...existing,
    ...changes,
    syncStatus: 'pending',
    syncError: undefined,
  };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(current.map(entry => entry.id === id ? updated : entry)));
  await addAuditoriaLocal({ entidade: 'producao', acao: 'update', referencia: id, resumo: `Visita atualizada: ${updated.cultura} no ${updated.quarteiraoNome}` });
  return updated;
}

export async function updateProducaoLocalSync(id: string, updates: Partial<Pick<ProducaoLocal, 'syncStatus' | 'syncError' | 'serverId'>>) {
  const current = await listProducaoLocal();
  const updated = current.map(entry => entry.id === id ? { ...entry, ...updates } : entry);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
}

export async function mergeProducoesFromServer(rows: any[]): Promise<number> {
  const current = await listProducaoLocal();
  const byServerId = new Map<number, ProducaoLocal>();
  current.forEach(entry => {
    if (entry.serverId != null) byServerId.set(Number(entry.serverId), entry);
  });

  let downloaded = 0;
  for (const row of rows) {
    const serverId = Number(row.id_producao);
    if (!Number.isFinite(serverId) || serverId <= 0) continue;
    const existing = byServerId.get(serverId);
    const date = String(row.data_atividade || '').slice(0, 10);
    const time = row.hora_visita ? `T${String(row.hora_visita).slice(0, 8)}` : 'T00:00:00';
    const payload: Record<string, any> = {
      id_quarteirao: row.id_quarteirao,
      seq: row.seq,
      id_face: row.id_face,
      id_imovel: row.id_imovel,
      hora_visita: row.hora_visita,
      visita_n_r: row.visita_n_r,
      pendencia: row.pendencia,
      imovel_insp: row.imovel_insp,
      nu_amostra_ini: row.nu_amostra_ini,
      nu_amostra_fim: row.nu_amostra_fim,
      qtd_tubitos: row.qtd_tubitos,
      depositos_eliminados: row.depositos_eliminados,
      a1: row.a1,
      a2: row.a2,
      b: row.b,
      c: row.c,
      d1: row.d1,
      d2: row.d2,
      e: row.e,
      imoveis_tratados: row.imoveis_tratados,
      larvicida_tipo: row.larvicida_tipo,
      larvicida_qtd_carga: row.larvicida_qtd_carga,
      larvicida_qtd_dep_trat: row.larvicida_qtd_dep_trat,
      adulticida_tipo: row.adulticida_tipo,
      adulticida_qtd_carga: row.adulticida_qtd_carga,
      id_zona: row.id_zona,
      atividade: row.atividade,
      data_atividade: date,
      ciclo_ano: row.ciclo_ano,
      cabecalho_tipo: row.cabecalho_tipo,
      cabecalho_zona_concluida: row.cabecalho_zona_concluida,
      latitude: row.latitude,
      longitude: row.longitude,
      id_localidade: row.id_localidade,
    };
    const record: ProducaoLocal = {
      id: existing?.id || `server-${serverId}`,
      quarteiraoId: Number(row.id_quarteirao),
      quarteiraoNome: row.nome_quadra || (row.numero_quadra ? `Quarteirão ${row.numero_quadra}` : `Quarteirão ${row.id_quarteirao}`),
      cultura: row.nome_atividade || String(row.atividade || 'Atividade'),
      safra: String(row.ciclo_ano || ''),
      areaPlantada: existing?.areaPlantada || '',
      quantidade: existing?.quantidade || '',
      valor: existing?.valor || '',
      payload,
      createdAt: existing?.createdAt || `${date}${time}`,
      syncStatus: 'synced',
      syncError: undefined,
      serverId,
    };
    if (!existing) downloaded++;
    byServerId.set(serverId, record);
  }

  const serverIds = new Set(byServerId.keys());
  const localOnly = current.filter(entry => entry.serverId == null || !serverIds.has(Number(entry.serverId)));
  const merged = [...byServerId.values(), ...localOnly].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  return downloaded;
}
