import 'dotenv/config';
import { crearAgente } from './agente.js';
import { usarSimulado, configModelo } from './modelo.js';

const agent = crearAgente();
if (!usarSimulado() && !configModelo().apiKey) {
  console.warn('Ojo: no hay GEMINI_API_KEY (u OPENAI_API_KEY). Usa MOCK_LLM=1 para probar sin clave.');
}
await agent.serve();
console.log(`Agente "${agent.config.nodeId}" escuchando en el puerto ${agent.config.port}${usarSimulado() ? ' (modo simulado)' : ''}`);
