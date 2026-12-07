// Lee un pull request público con la API de GitHub. No necesita token,
// pero si existe GITHUB_TOKEN lo usa para tener más margen de consultas.

export interface ArchivoPr {
  nombre: string;
  estado: string;
  agregadas: number;
  borradas: number;
  parche: string;
}

export interface ComentarioPr {
  autor: string;
  /** comentario | revisión | comentario en el código */
  tipo: string;
  /** Para revisiones: APPROVED, CHANGES_REQUESTED, COMMENTED */
  estadoRevision?: string;
  /** true si es quien fusionó el PR o un miembro/dueño del repo */
  esMantenedor: boolean;
  fecha: string;
  texto: string;
}

export interface DatosPr {
  url: string;
  repo: string;
  numero: number;
  titulo: string;
  descripcion: string;
  autor: string;
  estado: string;
  fusionado: boolean;
  fusionadoEn: string | null;
  fusionadoPor: string | null;
  ramaBase: string;
  agregadas: number;
  borradas: number;
  archivos: ArchivoPr[];
  diffRecortado: boolean;
  comentarios: ComentarioPr[];
  comentariosRecortados: boolean;
}

const esBot = (u: any) => u?.type === 'Bot' || /\[bot\]$/i.test(u?.login ?? '') || /^claassistant$/i.test(u?.login ?? '');

/**
 * Junta comentarios, revisiones y comentarios en el código, sin bots, en orden de fecha.
 * Recorta cada texto y el total para no pasarle al modelo más de lo necesario.
 */
export function juntarComentarios(
  generales: any[],
  revisiones: any[],
  enCodigo: any[],
  opciones: { autorPr: string; fusionadoPor: string | null; maxPorComentario?: number; maxTotal?: number }
): { comentarios: ComentarioPr[]; recortados: boolean } {
  const maxPor = opciones.maxPorComentario ?? 1200;
  const maxTotal = opciones.maxTotal ?? 6000;
  const rolMantenedor = (u: any, asociacion?: string) =>
    (opciones.fusionadoPor !== null && u?.login === opciones.fusionadoPor) || ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(asociacion ?? '');
  const crudos = [
    ...generales.map((c) => ({ c, tipo: 'comentario', fecha: c.created_at })),
    ...revisiones.filter((r) => (r.body ?? '').trim() || r.state === 'APPROVED' || r.state === 'CHANGES_REQUESTED').map((c) => ({ c, tipo: 'revisión', fecha: c.submitted_at })),
    ...enCodigo.map((c) => ({ c, tipo: 'comentario en el código', fecha: c.created_at }))
  ].filter(({ c }) => !esBot(c.user));
  crudos.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  let usado = 0;
  let recortados = false;
  const comentarios: ComentarioPr[] = [];
  for (const { c, tipo, fecha } of crudos) {
    let texto = String(c.body ?? '').replace(/\r/g, '').trim();
    if (texto.length > maxPor) {
      texto = texto.slice(0, maxPor) + ' [... recortado ...]';
      recortados = true;
    }
    if (usado + texto.length > maxTotal) {
      recortados = true;
      break;
    }
    usado += texto.length;
    comentarios.push({
      autor: c.user?.login ?? 'desconocido',
      tipo: tipo === 'comentario en el código' && c.path ? `comentario en el código (${c.path})` : tipo,
      ...(tipo === 'revisión' ? { estadoRevision: c.state } : {}),
      esMantenedor: rolMantenedor(c.user, c.author_association) && c.user?.login !== opciones.autorPr,
      fecha: String(fecha ?? ''),
      texto
    });
  }
  return { comentarios, recortados };
}

export function leerUrlPr(url: string): { dueno: string; repo: string; numero: number } {
  const m = url.trim().match(/^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i);
  if (!m) throw new Error(`No parece un enlace de PR de GitHub: ${url}`);
  return { dueno: m[1], repo: m[2], numero: Number(m[3]) };
}

/** Recorta los cambios para no mandarle al modelo más texto del necesario. */
export function recortarParches(archivos: ArchivoPr[], maxTotal = 12000, maxPorArchivo = 3000) {
  let usado = 0;
  let recortado = false;
  const salida = archivos.map((a) => {
    let parche = a.parche;
    if (parche.length > maxPorArchivo) {
      parche = parche.slice(0, maxPorArchivo) + '\n[... recortado ...]';
      recortado = true;
    }
    if (usado + parche.length > maxTotal) {
      const resto = Math.max(0, maxTotal - usado);
      parche = resto > 200 ? parche.slice(0, resto) + '\n[... recortado ...]' : '[sin espacio para mostrar este cambio]';
      recortado = true;
    }
    usado += parche.length;
    return { ...a, parche };
  });
  return { archivos: salida, recortado };
}

type Fetch = typeof fetch;

export async function obtenerPr(url: string, f: Fetch = fetch): Promise<DatosPr> {
  const { dueno, repo, numero } = leerUrlPr(url);
  const base = `https://api.github.com/repos/${dueno}/${repo}/pulls/${numero}`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'explicador-de-prs'
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  const r = await f(base, { headers });
  if (!r.ok) throw new Error(`GitHub respondió ${r.status} al pedir el PR ${dueno}/${repo}#${numero}`);
  const pr: any = await r.json();

  const rf = await f(`${base}/files?per_page=100`, { headers });
  if (!rf.ok) throw new Error(`GitHub respondió ${rf.status} al pedir los archivos del PR`);
  const archivosCrudos: any[] = await rf.json();

  const archivos: ArchivoPr[] = archivosCrudos.map((a) => ({
    nombre: a.filename,
    estado: a.status,
    agregadas: a.additions,
    borradas: a.deletions,
    parche: a.patch ?? '[cambio binario o demasiado grande para mostrar]'
  }));
  const recorte = recortarParches(archivos);

  // Comentarios: si GitHub falla aquí, seguimos sin ellos en vez de romper la explicación.
  const pedirLista = async (ruta: string): Promise<any[]> => {
    const rc = await f(ruta, { headers });
    if (!rc.ok) return [];
    const d = await rc.json();
    return Array.isArray(d) ? d : [];
  };
  const [generales, revisiones, enCodigo] = await Promise.all([
    pedirLista(`https://api.github.com/repos/${dueno}/${repo}/issues/${numero}/comments?per_page=100`),
    pedirLista(`${base}/reviews?per_page=100`),
    pedirLista(`${base}/comments?per_page=100`)
  ]);
  const autor = pr.user?.login ?? 'desconocido';
  const fusionadoPor = pr.merged_by?.login ?? null;
  const notas = juntarComentarios(generales, revisiones, enCodigo, { autorPr: autor, fusionadoPor });

  return {
    url,
    repo: `${dueno}/${repo}`,
    numero,
    titulo: pr.title,
    descripcion: (pr.body ?? '').slice(0, 4000),
    autor,
    estado: pr.state,
    fusionado: Boolean(pr.merged_at),
    fusionadoEn: pr.merged_at ?? null,
    fusionadoPor,
    ramaBase: pr.base?.ref ?? '',
    agregadas: pr.additions ?? 0,
    borradas: pr.deletions ?? 0,
    archivos: recorte.archivos,
    diffRecortado: recorte.recortado || archivosCrudos.length >= 100,
    comentarios: notas.comentarios,
    comentariosRecortados: notas.recortados
  };
}
