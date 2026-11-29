// Testlerin ortak kurulumu: geçici bir ofis klasörü, örnek ayar, sahte Claude.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ayarOku } from '../lib/ayar.mjs';
import { Projeler } from '../lib/projeler.mjs';
import { GorevKutusu } from '../lib/gorevler.mjs';

export const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SAHTE_CLAUDE = path.join(KOK, 'test-sahte', 'sahte-claude.mjs');
export const ayar = () => ayarOku(path.join(KOK, 'ofis.ayar.json'));

export function geciciOfis() {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'yazilim-ofisi-'));
  const projeler = new Projeler({ kok, veriDosyasi: path.join(kok, 'veri', 'projeler.json') });
  return { kok, projeler, sil: () => fs.rmSync(kok, { recursive: true, force: true }) };
}

export function kutuKur(o, ek = {}) {
  return new GorevKutusu({ kok: o.kok, ayar: ayar(), projeler: o.projeler, claudeYolu: SAHTE_CLAUDE, veriDosyasi: path.join(o.kok, 'veri', 'gorevler.json'), ...ek });
}

// Kutu işini bitirip boşta kalana kadar bekler.
export function bosBekle(kutu, ms = 20000) {
  return new Promise((ok, red) => {
    const z = setTimeout(() => red(new Error('zaman aşımı')), ms);
    const bak = () => setImmediate(() => { if (kutu.bosta()) { clearTimeout(z); kutu.off('bosta', bak); ok(); } });
    kutu.on('bosta', bak);
    bak();
  });
}

export function ortam(degerler) {
  const eski = {};
  for (const [k, v] of Object.entries(degerler)) { eski[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  return () => { for (const [k, v] of Object.entries(eski)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
}
