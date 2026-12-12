import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import db from '../database';

const router = Router();

router.get('/', authMiddleware, async (req: any, res) => {
  try {
    const userId = req.userId;

    const [quarteiroes, faces, imoveis, localidades, visitsByDayResult, activitiesByType] = await Promise.all([
      db('tb_quarteiroes').where('id_usuario', userId).count('* as count').first(),
      db('tb_faces').where('id_usuario', userId).count('* as count').first(),
      db('tb_imoveis').where('id_usuario', userId).count('* as count').first(),
      db('tb_localidades').where('id_usuario', userId).count('* as count').first(),
      db.raw(
        `SELECT TO_CHAR(days.day, 'YYYY-MM-DD') AS date, COUNT(p.id_producao)::int AS count
         FROM generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, INTERVAL '1 day') AS days(day)
         LEFT JOIN producao AS p
           ON p.data_atividade::date = days.day::date
           AND p.id_usuario = ?
           AND LOWER(TRIM(p.status::text)) = 'ativo'
         GROUP BY days.day
         ORDER BY days.day`,
        [userId],
      ),
      db('producao as p')
        .leftJoin('tb_atividades as a', db.raw("a.id_atividade::text = TRIM(p.atividade::text) AND TRIM(a.ibge_atividade::text) = TRIM(p.ibge_producao::text)"))
        .select(db.raw("COALESCE(NULLIF(TRIM(a.nome_atividade::text), ''), 'Atividade ' || NULLIF(TRIM(p.atividade::text), ''), 'Sem identificação') AS activity"))
        .count('* as count')
        .where('p.id_usuario', userId)
        .whereRaw("LOWER(TRIM(p.status::text)) = 'ativo'")
        .whereRaw("p.data_atividade::date BETWEEN CURRENT_DATE - INTERVAL '6 days' AND CURRENT_DATE")
        .groupByRaw("COALESCE(NULLIF(TRIM(a.nome_atividade::text), ''), 'Atividade ' || NULLIF(TRIM(p.atividade::text), ''), 'Sem identificação')")
        .orderBy('count', 'desc')
        .limit(5),
    ]);

    res.json({
      quarteiroes: Number(quarteiroes?.count || 0),
      faces: Number(faces?.count || 0),
      imoveis: Number(imoveis?.count || 0),
      localidades: Number(localidades?.count || 0),
      visitasPorDia: visitsByDayResult.rows.map((row: { date: string; count: number | string }) => ({
        date: row.date,
        count: Number(row.count),
      })),
      atividadesPorTipo: activitiesByType.map((row) => ({
        activity: String(row.activity || 'Sem identificação'),
        count: Number(row.count),
      })),
    });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
