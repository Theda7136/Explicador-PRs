import { z } from 'zod';
import type { DatosPr } from './github.js';

export const esquemaResumen = z.object({
  queCambia: z.string().describe('2 o 3 frases en español sencillo'),
  porQueImporta: z.string(),
  archivosClave: z.array(z.object({ archivo: z.string(), para: z.string() })).max(6)
});
export type Resumen = z.infer<typeof esquemaResumen>;

export const esquemaRiesgos = z.object({
  riesgos: z.array(z.string()).max(5),
  queProbar: z.array(z.string()).max(6),
  nivel: z.enum(['bajo', 'medio', 'alto'])
});
export type Riesgos = z.infer<typeof esquemaRiesgos>;

export const usarSimulado = () => process.env.MOCK_LLM === '1';

/** Configuración del modelo para el Agent. Gemini por defecto. */
export function configModelo() {
  const proveedor = (process.env.LLM_PROVIDER ?? 'gemini').toLowerCase();
  if (proveedor === 'openai') {
    return { provider: 'openai' as const, model: process.env.LLM_MODEL ?? 'gpt-4o-mini', apiKey: process.env.OPENAI_API_KEY };
  }
  // GEMINI_BASE_URL es opcional: sirve para pasar por un proxy propio. Si no está, va directo a Google.
  return {
    provider: 'google' as const,
    model: process.env.LLM_MODEL ?? 'gemini-3.5-flash',
    apiKey: process.env.GEMINI_API_KEY,
    ...(process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : {})
  };
}

export const instruccionesEstilo =
  'Escribe en español latino sencillo, como se lo contarías a un compañero de equipo en una frase corta. ' +
  'Usa palabras de todos los días. En queCambia y porQueImporta no pongas rutas de archivos, nombres de variables ni código; ' +
  'si hace falta un término técnico (por ejemplo cookie o CSRF), explícalo en pocas palabras la primera vez. ' +
  'Frases cortas y directas, sin relleno ni frases de vendedor. ' +
  'Escribe en tercera persona sobre el PR (por ejemplo "El PR cambia..."), no como si tú lo hubieras hecho. ' +
  'No traduzcas palabras que todo desarrollador usa en inglés, como cookie, proxy, token o test: déjalas así. ' +
  'Copia las rutas de archivos exactamente como aparecen en el PR. ' +
  'No inventes nada que no esté en el PR: si la descripción dice que algo no se probó, dilo tal cual, sin exagerar. ' +
  'Los comentarios y revisiones son más recientes que la descripción: si un mantenedor dice que ya probó o validó algo que la descripción daba como pendiente, ' +
  'ya no lo cuentes como pendiente y di quién lo validó. Usa solo lo que dicen los comentarios, no supongas pruebas que nadie mencionó. ' +
  'Si el PR ya está fusionado, no hables de él como si estuviera esperando aprobación.';

export function estadoLegible(pr: DatosPr): string {
  if (pr.fusionado) return `fusionado${pr.fusionadoPor ? ` por ${pr.fusionadoPor}` : ''}${pr.fusionadoEn ? ` el ${pr.fusionadoEn.slice(0, 10)}` : ''}`;
  return pr.estado === 'open' ? 'abierto, sin fusionar' : 'cerrado sin fusionar';
}

export function textoComentarios(pr: DatosPr): string {
  if (!pr.comentarios?.length) return 'Comentarios y revisiones: ninguno todavía.';
  const lineas = pr.comentarios.map((c) => {
    const quien = `${c.autor}${c.esMantenedor ? ' (mantenedor)' : c.autor === pr.autor ? ' (autor del PR)' : ''}`;
    const estado = c.estadoRevision ? `, ${c.estadoRevision === 'APPROVED' ? 'aprobó' : c.estadoRevision === 'CHANGES_REQUESTED' ? 'pidió cambios' : 'comentó'}` : '';
    return `- ${c.fecha.slice(0, 10)} · ${quien} · ${c.tipo}${estado}:\n  ${c.texto.replace(/\n+/g, ' ') || '(sin texto)'}`;
  });
  return `Comentarios y revisiones, del más viejo al más nuevo${pr.comentariosRecortados ? ' (recortados)' : ''}:\n${lineas.join('\n')}`;
}

export function textoPr(pr: DatosPr): string {
  const archivos = pr.archivos
    .map((a) => `### ${a.nombre} (${a.estado}, +${a.agregadas} -${a.borradas})\n${a.parche}`)
    .join('\n\n');
  return [
    `Repositorio: ${pr.repo}`,
    `PR #${pr.numero}: ${pr.titulo}`,
    `Autor: ${pr.autor} · Estado: ${estadoLegible(pr)} · Rama base: ${pr.ramaBase}`,
    `Descripción (escrita al abrir el PR):\n${pr.descripcion || '(sin descripción)'}`,
    textoComentarios(pr),
    `Cambios (${pr.archivos.length} archivos, +${pr.agregadas} -${pr.borradas})${pr.diffRecortado ? ', recortados' : ''}:`,
    archivos
  ].join('\n\n');
}

/** Deja solo archivos que de verdad están en el PR; corrige rutas recortadas por el modelo. */
export function limpiarArchivosClave(resumen: Resumen, pr: DatosPr): Resumen {
  const reales = pr.archivos.map((a) => a.nombre);
  const archivosClave = resumen.archivosClave.flatMap((a) => {
    const exacto = reales.find((r) => r === a.archivo);
    const porFinal = exacto ?? reales.find((r) => r.endsWith('/' + a.archivo.replace(/^\/+/, '')));
    return porFinal ? [{ ...a, archivo: porFinal }] : [];
  });
  return { ...resumen, archivosClave };
}

// ---------- Modo simulado (MOCK_LLM=1): respuestas armadas solo con los datos del PR ----------

const esPrueba = (n: string) => /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[jt]sx?$|_test\.(go|py)$/i.test(n);
const esConfig = (n: string) => /(^|\/)\.github\/|docker|compose|\.ya?ml$|\.env|config/i.test(n);
const esDoc = (n: string) => /\.mdx?$/i.test(n) || /(^|\/)docs\//i.test(n);

export function resumenSimulado(pr: DatosPr): Resumen {
  const pruebas = pr.archivos.filter((a) => esPrueba(a.nombre)).length;
  const soloPruebas = pruebas === pr.archivos.length;
  const clave = [...pr.archivos].sort((a, b) => b.agregadas + b.borradas - (a.agregadas + a.borradas)).slice(0, 4);
  return {
    queCambia:
      `[Simulado] El PR "${pr.titulo}" toca ${pr.archivos.length} archivo(s) en ${pr.repo}, con ${pr.agregadas} líneas nuevas y ${pr.borradas} borradas. ` +
      (soloPruebas ? 'Todos los cambios están en pruebas, no en el código que usa la gente.' : `${pruebas} de esos archivos son pruebas.`),
    porQueImporta: `[Simulado] Con una clave real de Gemini aquí saldría la explicación de por qué importa, sacada de la descripción del PR.`,
    archivosClave: clave.map((a) => ({
      archivo: a.nombre,
      para: esPrueba(a.nombre) ? 'pruebas' : esConfig(a.nombre) ? 'configuración' : esDoc(a.nombre) ? 'documentación' : 'código'
    }))
  };
}

export function riesgosSimulados(pr: DatosPr): Riesgos {
  const riesgos: string[] = [];
  const probar: string[] = [];
  if (pr.archivos.some((a) => esConfig(a.nombre))) riesgos.push('[Simulado] Cambia configuración o despliegue: puede afectar otros entornos.');
  if (pr.archivos.some((a) => /auth|session|cookie|csrf|token/i.test(a.nombre + a.parche))) {
    riesgos.push('[Simulado] Toca inicio de sesión o seguridad: un error aquí deja gente por fuera o abre un hueco.');
    probar.push('[Simulado] Entrar, salir y volver a entrar; probar con la sesión vencida.');
  }
  if (pr.diffRecortado) riesgos.push('[Simulado] El cambio es grande y se recortó; revisar a mano lo que no se mostró.');
  if (pr.archivos.every((a) => esPrueba(a.nombre))) probar.push('[Simulado] Correr la suite de pruebas en Windows y en Linux.');
  probar.push('[Simulado] Correr las pruebas del proyecto antes y después del cambio.');
  const total = pr.agregadas + pr.borradas;
  return { riesgos, queProbar: probar, nivel: total > 400 || riesgos.length >= 2 ? 'alto' : total > 60 || riesgos.length ? 'medio' : 'bajo' };
}
