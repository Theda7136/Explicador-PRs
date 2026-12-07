// Uso: npm run explicar -- https://github.com/dueno/repo/pull/123
// Pide la explicación al control plane, que a su vez llama al agente.
import 'dotenv/config';
import { NODE_ID } from './agente.js';

const url = process.argv[2];
if (!url) {
  console.error('Pásame el enlace del PR: npm run explicar -- https://github.com/dueno/repo/pull/123');
  process.exit(1);
}
const base = process.env.AGENTFIELD_URL ?? 'http://localhost:8080';
const r = await fetch(`${base}/api/v1/execute/${NODE_ID}.explicar_pr`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ input: { url } })
});
const datos: any = await r.json();
if (!r.ok) {
  console.error(`El control plane respondió ${r.status}:`, JSON.stringify(datos, null, 2));
  process.exit(1);
}
const s = datos.result ?? datos;
console.log(`\n${s.pr?.repo} #${s.pr?.numero}: ${s.pr?.titulo}${s.simulado ? '  (simulado)' : ''}`);
console.log(`Estado: ${s.pr?.fusionado ? `fusionado${s.pr?.fusionadoPor ? ` por ${s.pr.fusionadoPor}` : ''}` : 'sin fusionar'} · Comentarios leídos: ${s.pr?.comentariosLeidos ?? 0}`);
console.log(`\nQué cambia: ${s.queCambia}\nPor qué importa: ${s.porQueImporta}`);
console.log('\nArchivos clave:');
for (const a of s.archivosClave ?? []) console.log(`  - ${a.archivo}: ${a.para}`);
console.log(`\nRiesgo: ${s.nivel}`);
for (const x of s.riesgos ?? []) console.log(`  - ${x}`);
console.log('\nQué probar:');
for (const x of s.queProbar ?? []) console.log(`  - ${x}`);
console.log(`\nEjecución: ${datos.execution_id ?? '(sin id)'}`);
