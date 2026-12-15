// Lê as planilhas novas da pasta "planilhas/" e atualiza data/index.json e data/cargas/.
// Roda automaticamente no GitHub Actions a cada upload. Uso manual: node scripts/processar.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const XLSX = require('xlsx');
const DMS = require('../core.js');

const ROOT = path.join(__dirname, '..');
const PASTA = path.join(ROOT, 'planilhas');
const IDX = path.join(ROOT, 'data', 'index.json');
const DIR_CARGAS = path.join(ROOT, 'data', 'cargas');

const idx = fs.existsSync(IDX) ? JSON.parse(fs.readFileSync(IDX, 'utf8')) : { cargas: [] };
const hashes = new Set(idx.cargas.map(c => c.hash).filter(Boolean));
fs.mkdirSync(DIR_CARGAS, { recursive: true });

const arquivos = fs.existsSync(PASTA) ? fs.readdirSync(PASTA).filter(f => /\.(xls|xlsx|xlsm|csv)$/i.test(f)).sort() : [];
let novas = 0;
for (const nome of arquivos) {
  const buf = fs.readFileSync(path.join(PASTA, nome));
  const hash = crypto.createHash('sha1').update(buf).digest('hex');
  if (hashes.has(hash)) continue;
  try {
    const wb = XLSX.read(buf, { type: 'buffer' });
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
    const p = DMS.parseAoA(aoa, nome);
    if (!p.rows.length) throw new Error('nenhum lote encontrado');
    let data = p.dataExtracao;
    if (!data) { // tenta "dd-mm" ou "dd_mm" no nome do arquivo; senão, hoje
      const m = nome.match(/(\d{1,2})[-_.](\d{1,2})/); const hoje = new Date();
      data = m ? `${hoje.getFullYear()}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : hoje.toISOString().slice(0, 10);
    }
    const agora = new Date().toISOString();
    const id = 'c' + data.replace(/-/g, '') + '-' + hash.slice(0, 8);
    const arq = `data/cargas/${id}.json`;
    fs.writeFileSync(path.join(ROOT, arq), JSON.stringify({ v: 1, arquivo: nome, dataExtracao: data, fields: p.fields, rows: p.rows }));
    idx.cargas.push({ id, dataExtracao: data, ordem: data + '|' + agora, arquivo: nome, enviadoEm: agora, file: arq, hash,
      totais: DMS.resumo(p.rows.map(DMS.lote)) });
    hashes.add(hash); novas++;
    console.log(`OK  ${nome}: extração ${data}, ${p.rows.length} lotes` + (p.avisos.length ? ` | avisos: ${p.avisos.join(' ')}` : ''));
  } catch (e) {
    console.error(`ERRO ${nome}: ${e.message}`);
    process.exitCode = 1;
  }
}
idx.cargas.sort((a, b) => (a.ordem < b.ordem ? -1 : 1));
idx.atualizadoEm = new Date().toISOString();
fs.writeFileSync(IDX, JSON.stringify(idx));
console.log(novas ? `${novas} carga(s) nova(s). Total no histórico: ${idx.cargas.length}.` : 'Nenhuma planilha nova.');

// ---------- Safras anteriores: planilha final de cada safra (pasta "safras-anteriores/") ----------
// Nome do arquivo com os anos, ex.: "Safra 2024-2025.xls" -> safra 24/25. Gera data/safras/<id>.json e data/safras/index.json.
const PASTA_S = path.join(ROOT, 'safras-anteriores');
const DIR_S = path.join(ROOT, 'data', 'safras');
const IDX_S = path.join(DIR_S, 'index.json');
if (fs.existsSync(PASTA_S)) {
  fs.mkdirSync(DIR_S, { recursive: true });
  const sx = fs.existsSync(IDX_S) ? JSON.parse(fs.readFileSync(IDX_S, 'utf8')) : { safras: [] };
  let mudou = 0;
  for (const nome of fs.readdirSync(PASTA_S).filter(f => /\.(xls|xlsx|xlsm)$/i.test(f) && !/^~\$/.test(f)).sort()) {
    const m = nome.match(/(20\d{2})\D{1,3}(20\d{2})/);
    if (!m) { console.error(`ERRO ${nome}: coloque os anos no nome, ex.: "Safra 2024-2025.xls"`); process.exitCode = 1; continue; }
    const id = m[1] + '-' + m[2], label = m[1].slice(2) + '/' + m[2].slice(2);
    const buf = fs.readFileSync(path.join(PASTA_S, nome));
    const hash = crypto.createHash('sha1').update(buf).digest('hex');
    const atual = sx.safras.find(s => s.id === id);
    if (atual && atual.hash === hash) continue;
    try {
      const wb = XLSX.read(buf, { type: 'buffer' });
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      const p = DMS.parseAoA(aoa, nome);
      if (!p.rows.length) throw new Error('nenhum lote encontrado');
      const arq = `data/safras/${id}.json`;
      fs.writeFileSync(path.join(ROOT, arq), JSON.stringify({ v: 1, id, label, arquivo: nome, fields: p.fields, rows: p.rows }));
      const reg = { id, label, arquivo: nome, file: arq, hash, enviadoEm: new Date().toISOString(), totais: DMS.resumo(p.rows.map(DMS.lote)) };
      sx.safras = sx.safras.filter(s => s.id !== id).concat([reg]).sort((a, b) => (a.id < b.id ? 1 : -1));
      mudou++;
      console.log(`OK  safra ${label} (${nome}): ${p.rows.length} lotes`);
    } catch (e) { console.error(`ERRO ${nome}: ${e.message}`); process.exitCode = 1; }
  }
  if (mudou || !fs.existsSync(IDX_S)) fs.writeFileSync(IDX_S, JSON.stringify(sx));
}
