import { describe, expect, it } from 'vitest';
import { juntarComentarios, leerUrlPr, obtenerPr, recortarParches } from '../src/github.js';

describe('leerUrlPr', () => {
  it('lee dueño, repo y número', () => {
    expect(leerUrlPr('https://github.com/Agent-Field/agentfield/pull/1269')).toEqual({ dueno: 'Agent-Field', repo: 'agentfield', numero: 1269 });
  });
  it('acepta enlaces a la pestaña de archivos', () => {
    expect(leerUrlPr('https://github.com/Blandskron/KronDocs/pull/141/files').numero).toBe(141);
  });
  it('rechaza enlaces que no son de un PR', () => {
    expect(() => leerUrlPr('https://github.com/Agent-Field/agentfield/issues/1268')).toThrow();
    expect(() => leerUrlPr('https://gitlab.com/a/b/pull/1')).toThrow();
  });
});

describe('recortarParches', () => {
  const a = (nombre: string, n: number) => ({ nombre, estado: 'modified', agregadas: 1, borradas: 0, parche: 'x'.repeat(n) });
  it('no toca cambios pequeños', () => {
    const r = recortarParches([a('a.ts', 100)]);
    expect(r.recortado).toBe(false);
    expect(r.archivos[0].parche).toHaveLength(100);
  });
  it('recorta un archivo muy largo y el total', () => {
    const r = recortarParches([a('a.ts', 5000), a('b.ts', 5000), a('c.ts', 5000), a('d.ts', 5000), a('e.ts', 5000)], 8000, 3000);
    expect(r.recortado).toBe(true);
    expect(r.archivos[0].parche).toContain('[... recortado ...]');
    expect(r.archivos.at(-1)!.parche).toBe('[sin espacio para mostrar este cambio]');
  });
});

describe('obtenerPr', () => {
  it('arma los datos con las dos respuestas de GitHub', async () => {
    const pedidas: string[] = [];
    const falsoFetch = (async (url: string) => {
      pedidas.push(url);
      const cuerpo = url.endsWith('/files?per_page=100')
        ? [{ filename: 'sdk/typescript/tests/x.test.ts', status: 'modified', additions: 5, deletions: 2, patch: '@@ -1 +1 @@' }]
        : url.includes('/issues/1269/comments')
          ? [{ user: { login: 'github-actions[bot]', type: 'Bot' }, body: 'cobertura', created_at: '2026-12-07T10:00:00Z' }]
          : url.includes('/reviews')
            ? [{ user: { login: 'AbirAbbas', type: 'User' }, author_association: 'CONTRIBUTOR', state: 'APPROVED', body: 'Linux, Node 20: pass.', submitted_at: '2026-12-07T16:00:00Z' }]
            : url.includes('/pulls/1269/comments')
              ? []
              : { title: 'fix: algo', body: 'desc', user: { login: 'Theda7136' }, state: 'closed', merged_at: '2026-12-07T17:09:37Z', merged_by: { login: 'AbirAbbas' }, base: { ref: 'main' }, additions: 5, deletions: 2 };
      return new Response(JSON.stringify(cuerpo), { status: 200 });
    }) as unknown as typeof fetch;
    const pr = await obtenerPr('https://github.com/Agent-Field/agentfield/pull/1269', falsoFetch);
    expect(pedidas[0]).toBe('https://api.github.com/repos/Agent-Field/agentfield/pulls/1269');
    expect(pr.fusionado).toBe(true);
    expect(pr.archivos).toHaveLength(1);
    expect(pr.autor).toBe('Theda7136');
    expect(pr.fusionadoPor).toBe('AbirAbbas');
    expect(pr.comentarios).toEqual([expect.objectContaining({ autor: 'AbirAbbas', tipo: 'revisión', estadoRevision: 'APPROVED', esMantenedor: true })]);
  });
  it('sigue sin comentarios si GitHub falla al pedirlos', async () => {
    const falsoFetch = (async (url: string) => {
      if (url.includes('comments') || url.includes('reviews')) return new Response('{}', { status: 403 });
      const cuerpo = url.endsWith('/files?per_page=100') ? [] : { title: 't', body: '', user: { login: 'x' }, state: 'open', merged_at: null, base: { ref: 'main' } };
      return new Response(JSON.stringify(cuerpo), { status: 200 });
    }) as unknown as typeof fetch;
    const pr = await obtenerPr('https://github.com/a/b/pull/2', falsoFetch);
    expect(pr.comentarios).toEqual([]);
    expect(pr.fusionado).toBe(false);
  });
  it('explica el error si GitHub no encuentra el PR', async () => {
    const falsoFetch = (async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;
    await expect(obtenerPr('https://github.com/a/b/pull/1', falsoFetch)).rejects.toThrow('404');
  });
});

describe('juntarComentarios', () => {
  it('quita bots, ordena por fecha y recorta textos largos', () => {
    const r = juntarComentarios(
      [{ user: { login: 'b' }, author_association: 'NONE', body: 'segundo', created_at: '2026-12-02' }, { user: { login: 'CLAassistant' }, body: 'cla', created_at: '2026-12-01' }],
      [{ user: { login: 'dueno' }, author_association: 'OWNER', state: 'CHANGES_REQUESTED', body: 'x'.repeat(50), submitted_at: '2026-12-01' }],
      [],
      { autorPr: 'autor', fusionadoPor: null, maxPorComentario: 20 }
    );
    expect(r.comentarios.map((c) => c.autor)).toEqual(['dueno', 'b']);
    expect(r.comentarios[0].esMantenedor).toBe(true);
    expect(r.comentarios[0].texto).toContain('[... recortado ...]');
    expect(r.recortados).toBe(true);
  });
});
