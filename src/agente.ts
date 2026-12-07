import { Agent } from '@agentfield/sdk';
import { obtenerPr, type DatosPr } from './github.js';
import {
  configModelo,
  esquemaResumen,
  esquemaRiesgos,
  instruccionesEstilo,
  limpiarArchivosClave,
  resumenSimulado,
  riesgosSimulados,
  textoPr,
  usarSimulado,
  type Resumen,
  type Riesgos
} from './modelo.js';

export const NODE_ID = process.env.AGENT_ID ?? 'explicador-prs';

export function crearAgente() {
  const agent = new Agent({
    nodeId: NODE_ID,
    agentFieldUrl: process.env.AGENTFIELD_URL ?? 'http://localhost:8080',
    port: Number(process.env.PORT ?? 8005),
    publicUrl: process.env.AGENT_CALLBACK_URL,
    version: '0.1.0',
    devMode: true,
    tags: ['github', 'pull-requests', 'español'],
    aiConfig: { ...configModelo(), temperature: 0.2 }
  });

  // 1. Trae el PR desde la API pública de GitHub.
  agent.reasoner<{ url: string }, DatosPr>(
    'obtener_pr',
    async (ctx) => {
      ctx.note(`Leyendo ${ctx.input.url}`, ['github']);
      const pr = await obtenerPr(ctx.input.url);
      ctx.note(`${pr.archivos.length} archivos, +${pr.agregadas} -${pr.borradas}${pr.diffRecortado ? ' (recortado)' : ''}, ${pr.comentarios.length} comentarios`, ['github']);
      return pr;
    },
    { description: 'Trae título, descripción, archivos, cambios, comentarios y revisiones de un PR público de GitHub' }
  );

  // 2. Explica qué cambia y por qué importa.
  agent.reasoner<{ pr: DatosPr }, Resumen>(
    'resumir',
    async (ctx) => {
      if (usarSimulado()) {
        ctx.note('Modo simulado: sin llamar al modelo', ['simulado']);
        return resumenSimulado(ctx.input.pr);
      }
      const resumen: Resumen = await ctx.ai(
        `Explica este pull request.\n- queCambia: 2 o 3 frases.\n- porQueImporta: una o dos frases.\n- archivosClave: hasta 6, con para qué sirve cada uno.\n\n${textoPr(ctx.input.pr)}`,
        { system: instruccionesEstilo, schema: esquemaResumen, mode: 'json' }
      );
      return limpiarArchivosClave(resumen, ctx.input.pr);
    },
    { description: 'Explica en español sencillo qué cambia el PR y por qué importa' }
  );

  // 3. Busca riesgos y dice qué conviene probar.
  agent.reasoner<{ pr: DatosPr }, Riesgos>(
    'revisar_riesgos',
    async (ctx) => {
      if (usarSimulado()) {
        ctx.note('Modo simulado: sin llamar al modelo', ['simulado']);
        return riesgosSimulados(ctx.input.pr);
      }
      return ctx.ai(
        `Revisa este pull request como lo haría alguien que lo va a aprobar.\n- riesgos: hasta 5, concretos, basados en el código que se ve.\n- queProbar: hasta 6 pruebas manuales o automáticas.\n- nivel: bajo, medio o alto.\n\n${textoPr(ctx.input.pr)}`,
        { system: instruccionesEstilo, schema: esquemaRiesgos, mode: 'json' }
      );
    },
    { description: 'Señala riesgos del PR y qué conviene probar antes de aprobarlo' }
  );

  // Orquestador: encadena los tres pasos. Cada llamada queda como ejecución hija en el control plane.
  agent.reasoner<{ url: string }, any>(
    'explicar_pr',
    async (ctx) => {
      const pr: DatosPr = await ctx.call(`${NODE_ID}.obtener_pr`, { url: ctx.input.url });
      const [resumen, riesgos]: [Resumen, Riesgos] = await Promise.all([
        ctx.call(`${NODE_ID}.resumir`, { pr }),
        ctx.call(`${NODE_ID}.revisar_riesgos`, { pr })
      ]);
      ctx.note(`Listo: riesgo ${riesgos.nivel}`, ['resultado']);
      return {
        pr: { repo: pr.repo, numero: pr.numero, titulo: pr.titulo, autor: pr.autor, fusionado: pr.fusionado, fusionadoPor: pr.fusionadoPor, comentariosLeidos: pr.comentarios.length, url: pr.url },
        simulado: usarSimulado(),
        ...resumen,
        ...riesgos
      };
    },
    { description: 'Recibe el enlace de un PR y devuelve qué cambia, por qué importa, riesgos y qué probar' }
  );

  return agent;
}
