import NetInfo from '@react-native-community/netinfo';
import { getDatabase } from '../storage/db';
import { quarteiraoLocalRepo } from '../repos/quarteiraoLocalRepo';
import { authService, getApiUrlForDisplay, producaoService } from '../services/api';
import { listProducaoLocal, mergeProducoesFromServer, updateProducaoLocalSync } from '../services/producaoLocal';
import { listFacesLocais } from '../services/faceLocal';
import { saveReferenceSnapshot } from '../services/syncCache';

const API_BASE_URL = getApiUrlForDisplay();
const SYNC_REQUEST_TIMEOUT_MS = 60_000;

let syncInProgress = false;

class SyncAuthenticationError extends Error {
  constructor() {
    super('Sua sessão expirou ou não é mais válida. Entre novamente para sincronizar.');
    this.name = 'SyncAuthenticationError';
  }
}

const fetchWithTimeout = async (url: string, init: RequestInit = {}) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SYNC_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('O servidor demorou para responder. Verifique a conexão e tente novamente.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
};

const fetchWithSession = async (url: string, init: RequestInit = {}) => {
  const request = () => fetchWithTimeout(url, { ...init, headers: authService.getAuthHeaders() });
  const response = await request();
  if (response.status !== 401) return response;

  if (!(await authService.refreshSession())) throw new SyncAuthenticationError();
  const retryResponse = await request();
  if (retryResponse.status === 401) throw new SyncAuthenticationError();
  return retryResponse;
};

const responseError = async (response: Response, action: string) => {
  let detail = '';
  try {
    const body = await response.json();
    detail = body.error || body.message || '';
  } catch {
    // Usa o status HTTP se o servidor não devolver JSON.
  }
  return new Error(`${action} (${response.status})${detail ? `: ${detail}` : ''}`);
};

const saveLastSync = async () => {
  const db = getDatabase();
  const syncedAt = new Date().toISOString();
  await new Promise<void>((resolve, reject) => {
    db.transaction(tx => {
      tx.executeSql('INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)', ['last_sync_at', syncedAt]);
    }, reject, resolve);
  });
};

export const SyncService = {
  async isOnline(): Promise<boolean> {
    const state = await NetInfo.fetch();
    return state.isConnected === true;
  },

  // Executado automaticamente ao entrar no app ou recuperar a conexão: só baixa dados do servidor.
  async downloadReferenceData(): Promise<number> {
    if (syncInProgress) throw new Error('Sincronização já em andamento');
    if (!(await this.isOnline())) throw new Error('Sem conexão com a internet');
    syncInProgress = true;
    try {
      const response = await fetchWithSession(`${API_BASE_URL}/sync/reference`);
      if (!response.ok) throw await responseError(response, 'Falha ao baixar os cadastros');
      const referenceData = await response.json();
      const names = ['zonas', 'localidades', 'quarteiroes', 'faces', 'imoveis'] as const;
      for (const name of names) {
        if (!Array.isArray(referenceData[name])) {
          throw new Error(`O servidor não retornou uma lista válida de ${name}.`);
        }
      }

      const productionOptions = await producaoService.getOpcoes();
      await saveReferenceSnapshot({ ...referenceData, producaoOpcoes: productionOptions }, authService.getUserId() || 'default');

      // Mantém os quarteirões na base local usada pelo módulo de sincronização.
      for (const quarteirao of referenceData.quarteiroes) {
        await quarteiraoLocalRepo.upsertFromServer(quarteirao);
      }
      await saveLastSync();
      return names.reduce((total, name) => total + referenceData[name].length, 0);
    } finally {
      syncInProgress = false;
    }
  },

  // O botão manual envia apenas produções pendentes e baixa as produções existentes no banco.
  async sync(): Promise<{ pushed: { success: number; conflicts: number; errors: number }; pulled: number }> {
    if (syncInProgress) throw new Error('Sincronização já em andamento');
    if (!(await this.isOnline())) throw new Error('Sem conexão com a internet');
    syncInProgress = true;
    try {
      const pushed = await this.pushProductions();
      const pulled = await this.pullProductions();
      await saveLastSync();
      return { pushed, pulled };
    } finally {
      syncInProgress = false;
    }
  },

  async pushProductions(): Promise<{ success: number; conflicts: number; errors: number }> {
    let success = 0;
    let errors = 0;
    const pending = (await listProducaoLocal()).filter(entry => entry.syncStatus === 'pending' || entry.syncStatus === 'error');

    for (const entry of pending) {
      try {
        const payload = entry.payload || {
          id_quarteirao: entry.quarteiraoId,
          atividade: entry.cultura,
          data_atividade: entry.createdAt.slice(0, 10),
          ciclo_ano: entry.safra,
        };
        const response = await fetchWithSession(`${API_BASE_URL}/sync/push`, {
          method: 'POST',
          body: JSON.stringify({
            op_id: `producao-${entry.id}`,
            entity: 'producao',
            op: entry.serverId ? 'update' : 'create',
            server_id: entry.serverId ?? null,
            payload,
          }),
        });
        if (!response.ok) throw await responseError(response, 'Falha ao enviar produção');
        const result = await response.json();
        if (result.status !== 'applied') throw new Error(result.message || 'O servidor não confirmou o envio da produção.');
        await updateProducaoLocalSync(entry.id, { syncStatus: 'synced', syncError: undefined, serverId: result.server_id });
        success++;
      } catch (error: any) {
        if (error?.name === 'SyncAuthenticationError') throw error;
        await updateProducaoLocalSync(entry.id, { syncStatus: 'error', syncError: error?.message || 'Falha ao enviar produção.' });
        errors++;
      }
    }

    return { success, conflicts: 0, errors };
  },

  async pullProductions(): Promise<number> {
    let after = 0;
    let downloaded = 0;
    const pageSize = 250;
    while (true) {
      const response = await fetchWithSession(`${API_BASE_URL}/sync/productions?after=${after}&limit=${pageSize}`);
      if (!response.ok) throw await responseError(response, 'Falha ao baixar produções');
      const data = await response.json();
      const productions = Array.isArray(data.productions) ? data.productions : [];
      downloaded += await mergeProducoesFromServer(productions);
      const next = Number(data.cursor);
      if (productions.length < pageSize || !Number.isFinite(next) || next <= after) break;
      after = next;
    }
    return downloaded;
  },

  // Pull legado de quarteirões, disponível para sincronização de referência incremental.
  async pull(): Promise<number> {
    const db = getDatabase();
    const cursorRow = await new Promise<any>((resolve, reject) => {
      db.transaction(tx => {
        tx.executeSql(
          'SELECT value FROM sync_meta WHERE key = ?',
          ['pull_cursor'],
          (_, { rows }) => resolve(rows.length > 0 ? rows.item(0) : null),
          (_, error) => { reject(error); return false; }
        );
      });
    });
    let cursor = cursorRow?.value || '0';
    let applied = 0;

    while (true) {
      const response = await fetchWithSession(`${API_BASE_URL}/sync/pull?since=${encodeURIComponent(cursor)}`);
      if (!response.ok) throw await responseError(response, 'Falha ao baixar alterações');
      const data = await response.json();
      const changes = data.changes || [];
      for (const change of changes) {
        if (change.op === 'delete') {
          await new Promise<void>((resolve, reject) => {
            db.transaction(tx => tx.executeSql('DELETE FROM local_quarteiroes WHERE server_id = ?', [change.server_id]), reject, resolve);
          });
        } else {
          await quarteiraoLocalRepo.upsertFromServer(change.data);
        }
        applied++;
      }
      const nextCursor = data.cursor || cursor;
      await new Promise<void>((resolve, reject) => {
        db.transaction(tx => {
          tx.executeSql('INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)', ['pull_cursor', nextCursor]);
        }, reject, resolve);
      });
      if (changes.length < 100 || String(nextCursor) === String(cursor)) break;
      cursor = String(nextCursor);
    }
    return applied;
  },

  async getSyncStatus() {
    const db = getDatabase();
    const [faces, producoes] = await Promise.all([listFacesLocais(), listProducaoLocal()]);
    const localPending = faces.filter(face => face.syncStatus === 'pending' || face.syncStatus === 'error').length +
      producoes.filter(entry => entry.syncStatus === 'pending' || entry.syncStatus === 'error').length;
    return new Promise<{ pending: number; conflicts: number; lastSync: string | null }>((resolve, reject) => {
      db.transaction(tx => {
        let pending = 0;
        let conflicts = 0;
        let lastSync: string | null = null;
        tx.executeSql(`SELECT COUNT(*) as count FROM sync_outbox WHERE status IN ('pending', 'error')`, [], (_, { rows }) => { pending = rows.item(0).count; });
        tx.executeSql(`SELECT COUNT(*) as count FROM sync_outbox WHERE status = 'conflict'`, [], (_, { rows }) => { conflicts = rows.item(0).count; });
        tx.executeSql(`SELECT value FROM sync_meta WHERE key = 'last_sync_at'`, [], (_, { rows }) => {
          lastSync = rows.length > 0 ? rows.item(0).value : null;
          resolve({ pending: pending + localPending, conflicts, lastSync });
        }, (_, error) => { reject(error); return false; });
      });
    });
  },
};
