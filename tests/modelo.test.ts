import { afterEach, describe, expect, it } from 'vitest';
import { textoPr, estadoLegible, limpiarArchivosClave, configModelo, esquemaResumen, esquemaRiesgos, resumenSimulado, riesgosSimulados } from '../src/modelo.js';
import type { DatosPr } from '../src/github.js';

const pr = (archivos: [string, string][], extra: Partial<DatosPr> = {}): DatosPr => ({
  url: 'https://github.com/a/b/pull/1', repo: 'a/b', numero: 1, titulo: 't', descripcion: '', autor: 'x',
  estado: 'open', fusionado: false, fusionadoEn: null, fusionadoPor: null, ramaBase: 'main', agregadas: 5, borradas: 2, diffRecortado: false,
  comentarios: [], comentariosRecortados: false,
  archivos: archivos.map(([nombre, parche]) => ({ nombre, estado: 'modified', agregadas: 5, borradas: 2, parche })),
  ...extra
});

afterEach(() => { delete process.env.LLM_PROVIDER; delete process.env.LLM_MODEL; delete process.env.GEMINI_BASE_URL; });

describe('configModelo', () => {
  it('usa Gemini por defecto', () => {
    expect(configModelo()).toMatchObject({ provider: 'google', model: 'gemini-3.5-flash' });
    expect(configModelo()).not.toHaveProperty('baseUrl');
  });
  it('usa GEMINI_BASE_URL si existe', () => {
    process.env.GEMINI_BASE_URL = 'http://localhost:9000/v1beta';
    expect(configModelo()).toMatchObject({ baseUrl: 'http://localhost:9000/v1beta' });
  });
  it('permite OpenAI', () => {
    process.env.LLM_PROVIDER = 'openai';
    expect(configModelo().provider).toBe('openai');
  });
});

describe('modo simulado', () => {
  it('un PR solo de pruebas sale con riesgo bajo y respeta los esquemas', () => {
    const p = pr([['sdk/typescript/tests/memory_redirects.test.ts', '@@']]);
    const r = riesgosSimulados(p);
    expect(r.nivel).toBe('bajo');
    expect(esquemaRiesgos.parse(r)).toBeTruthy();
    expect(esquemaResumen.parse(resumenSimulado(p)).queCambia).toContain('pruebas');
  });
  it('un PR que toca la sesión avisa del riesgo', () => {
    const r = riesgosSimulados(pr([['frontend/src/auth/session.ts', 'cookie csrf']]));
    expect(r.riesgos.join(' ')).toContain('inicio de sesión');
    expect(r.nivel).not.toBe('bajo');
  });
});

describe('limpiarArchivosClave', () => {
  it('corrige rutas recortadas y quita archivos que no están en el PR', () => {
    const p = pr([['frontend/tests/cookie-session-mode.test.js', '@@'], ['frontend/src/a.ts', '@@']]);
    const r = limpiarArchivosClave(
      { queCambia: 'x', porQueImporta: 'y', archivosClave: [
        { archivo: 'tests/cookie-session-mode.test.js', para: 'pruebas' },
        { archivo: 'frontend/src/a.ts', para: 'código' },
        { archivo: 'inventado.ts', para: '?' }
      ] },
      p
    );
    expect(r.archivosClave.map((a) => a.archivo)).toEqual(['frontend/tests/cookie-session-mode.test.js', 'frontend/src/a.ts']);
  });
});

describe('textoPr con comentarios', () => {
  it('marca al mantenedor y pone su revisión después de la descripción', () => {
    const p = pr([['a.test.ts', '@@']], {
      descripcion: 'Falta validar en Linux y Node 20.',
      fusionado: true, fusionadoEn: '2026-12-07T17:09:37Z', fusionadoPor: 'AbirAbbas',
      comentarios: [{ autor: 'AbirAbbas', tipo: 'revisión', estadoRevision: 'APPROVED', esMantenedor: true, fecha: '2026-12-07T16:00:00Z', texto: 'Linux, Node 20: full SDK suite and tsc pass.' }]
    });
    const t = textoPr(p);
    expect(t).toContain('fusionado por AbirAbbas el 2026-12-07');
    expect(t).toContain('AbirAbbas (mantenedor) · revisión, aprobó');
    expect(t.indexOf('Falta validar')).toBeLessThan(t.indexOf('Linux, Node 20'));
  });
  it('dice cuando no hay comentarios y cuando sigue abierto', () => {
    const p = pr([['a.ts', '@@']]);
    expect(textoPr(p)).toContain('ninguno todavía');
    expect(estadoLegible(p)).toBe('abierto, sin fusionar');
  });
});
